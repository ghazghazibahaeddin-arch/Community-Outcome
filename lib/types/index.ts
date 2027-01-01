// Community OS — Type Definitions
import type { PersonalPreferences } from './growth';
export * from './growth';

export type Language = 'en' | 'ar';

export type UserRole = 
  | 'platform_admin'
  | 'community_owner'
  | 'admin'
  | 'moderator'
  | 'reviewer'
  | 'event_organizer'
  | 'task_manager'
  | 'expert'
  | 'member'
  | 'guest';

export interface User {
  id: string;
  name: string;
  email: string;
  avatar: string;
  bio: string;
  platformRole: 'platform_admin' | 'community_owner' | 'user';
  createdAt: string;
  identities: {
    discordId?: string;
    discordUsername?: string;
    telegramId?: string;
    telegramUsername?: string;
    linkedAt?: string;
  };
  passport: MemberPassport;
  privacy: PrivacySettings;
  notificationPreferences?: NotificationPreferences;
  policyConsent?: PolicyConsent;
  personalPreferences?: PersonalPreferences;
}

export interface AuthAccount {
  id: string; // matches User.id
  email: string;
  passwordHash: string;
  salt: string;
  emailVerified: boolean;
  resetToken?: string;
  resetTokenExpiry?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  id: string;
  tokenHash: string;
  /** @deprecated Transitional field only for legacy unhashed local rows; never store plaintext tokens in Supabase. */
  token?: string;
  userId: string;
  provider?: 'telegram' | 'discord' | 'email';
  externalUserId?: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  revokedAt?: string;
  userAgent?: string;
  ip?: string;
}

export interface DevEmail {
  id: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  resetUrl?: string;
  resetToken?: string;
  deliveryProvider?: 'resend' | 'dev_inbox';
  deliveryStatus?: 'sent' | 'failed' | 'queued';
  deliveryError?: string;
  sentAt: string;
}

export interface NotificationPreferences {
  replies: boolean;
  offerAccepted: boolean;
  contributionVerified: boolean;
  taskAssigned: boolean;
  eventChanges: boolean;
  skillMatches: boolean;
  digestFrequency: 'instant' | 'daily' | 'weekly' | 'off';
  quietHoursStart?: string; // e.g. '22:00' UTC/local HH:MM
  quietHoursEnd?: string;   // e.g. '07:00'
  groupSimilarEvents?: boolean;
  remindersEnabled?: boolean;
}

export interface PrivacySettings {
  showBio: boolean;
  showSkills: boolean;
  showVerifiedOnly: boolean;
  allowDiscovery: boolean;
  allowCrossCommunitySharing: boolean;
  shareableRecordIds: string[];
  showPortfolio?: boolean;
  showCommunities?: boolean;
  showActivity?: boolean;
  showContact?: boolean;
  showRecap?: boolean;
  weeklyStoryNote?: string;
  weeklyStoryHiddenKeys?: string[];
}

export interface MemberPassport {
  displayName: string;
  biography: string;
  skills: {
    id?: string;
    name: string;
    level?: string;
    verified: boolean;
    verificationSource?: 'self' | 'endorsed' | 'evidence_verified';
    endorsementsCount?: number;
    verifiedByCommunityId?: string;
  }[];
  interests: string[];
  languages: string[];
  collaborationPreferences: string;
  portfolioLinks: string[];
  isPublic: boolean;
  canHelpWith?: string[];
  needsHelpWith?: string[];
}

export interface SavedItem {
  id: string;
  userId: string;
  itemType: 'request' | 'task' | 'event' | 'challenge' | 'community' | 'knowledge';
  itemId: string;
  communityId?: string;
  title: string;
  url?: string;
  note?: string;
  createdAt: string;
}

export interface PolicyConsent {
  privacyVersion: string;
  termsVersion: string;
  acceptedAt: string;
  source?: 'signup' | 'privacy_page' | 'settings' | 'miniapp';
}

export type SupportTicketCategory =
  | 'bug'
  | 'question'
  | 'privacy'
  | 'billing'
  | 'abuse'
  | 'repair';

export interface SupportTicket {
  id: string;
  referenceCode: string;
  userId?: string;
  name?: string;
  email: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
  pageUrl?: string;
  status: 'open' | 'acknowledged' | 'resolved';
  emailDelivered: boolean;
  emailError?: string;
  createdAt: string;
}

export interface BotReadinessChecklist {
  credentialsValid: boolean;
  botInGroup: boolean;
  permissionsValid: boolean;
  webhookActive: boolean;
  mappingValid: boolean;
  e2eTested: boolean;
  lastE2eTestedAt?: string;
}

export interface BotServiceSettings {
  autoBroadcastRequests?: boolean;
  autoBroadcastTasks?: boolean;
  autoBroadcastContributions?: boolean;
  enableHelpRequests?: boolean;
  enableTasks?: boolean;
  enableContributions?: boolean;
  enableEvents?: boolean;
  allowedCreatorRoles?: UserRole[];
  allowedReviewerRoles?: UserRole[];
}

export interface Community {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  avatar: string;
  coverImage: string;
  ownerId: string;
  createdAt: string;
  rules: string[];
  discordConfig: {
    connected: boolean;
    serverId?: string;
    serverName?: string;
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
    status: 'not_configured' | 'unverified' | 'connected' | 'error' | 'not_connected' | 'setup_required' | 'bot_not_installed' | 'verification_pending' | 'connected_and_verified' | 'connected_with_restricted_permissions' | 'disconnected';
    botPresence?: boolean;
    permissions?: string[];
    missingPermissions?: string[];
    slashCommandsRegistered?: number;
    menuMessageId?: string;
    lastChecked?: string;
    lastError?: string;
    lastE2eTestedAt?: string;
    readiness?: BotReadinessChecklist;
    serviceSettings?: BotServiceSettings;
  };
  telegramConfig: {
    connected: boolean;
    groupId?: string;
    groupTitle?: string;
    channelId?: string;
    requestsTopicId?: number;
    tasksTopicId?: number;
    announcementsTopicId?: number;
    pollsTopicId?: number;
    status: 'not_configured' | 'unverified' | 'connected' | 'error' | 'not_connected' | 'setup_required' | 'bot_not_installed' | 'verification_pending' | 'connected_and_verified' | 'connected_with_restricted_permissions' | 'disconnected';
    botMembership?: boolean;
    botIsAdmin?: boolean;
    permissions?: string[];
    missingPermissions?: string[];
    webhookActive?: boolean;
    commandsRegistered?: number;
    menuMessageId?: string;
    lastChecked?: string;
    lastError?: string;
    lastE2eTestedAt?: string;
    readiness?: BotReadinessChecklist;
    serviceSettings?: BotServiceSettings;
  };
  connectedDiscordServers?: {
    serverId: string;
    serverName: string;
    channelId?: string;
    channelName?: string;
    status: string;
    connectedAt: string;
    permissions?: string[];
    missingPermissions?: string[];
    botPresence?: boolean;
  }[];
  connectedTelegramGroups?: {
    groupId: string;
    groupTitle: string;
    channelId?: string;
    status: string;
    connectedAt: string;
    permissions?: string[];
    botIsAdmin?: boolean;
    botMembership?: boolean;
  }[];
  contributionCategories: {
    id: string;
    name: string;
    nameAr: string;
    description: string;
    requiresReview: boolean;
  }[];
  welcomeMessage?: string;
  branding?: {
    accentColor?: string;
    logoUrl?: string;
    hidePoweredByBadge?: boolean;
    customHeaderText?: string;
  };
  settings?: {
    autoAnnounceVerifiedOutcomes?: boolean;
    requireInviteCode?: boolean;
    minPeerReviews?: number;
  };
}

export type MembershipStatus =
  | 'verified'
  | 'pending'
  | 'left'
  | 'removed'
  | 'suspended'
  | 'verification_expired';

export type VerificationMethod =
  | 'discord_oauth_guilds'
  | 'discord_guild_check'
  | 'telegram_group_check'
  | 'invite_code'
  | 'owner_created'
  | 'manual';

export interface CommunityMembership {
  id: string;
  userId: string;
  communityId: string;
  role: UserRole;
  platform?: 'discord' | 'telegram' | 'web';
  externalUserId?: string;
  externalChatId?: string;
  status?: MembershipStatus;
  verificationMethod?: VerificationMethod;
  verifiedAt?: string;
  lastVerifiedAt?: string;
  revokedAt?: string;
  revocationReason?: string;
  statusReason?: string;
  joinedAt: string;
  firstMeaningfulActionAt?: string;
  onboardingStatus: 'started' | 'interests_selected' | 'first_action_completed';
  moderationStatus?: 'active' | 'warned' | 'suspended';
  warningsCount?: number;
  moderationNote?: string;
}

export interface ExternalAuthAccount {
  id: string;
  userId: string;
  provider: 'discord' | 'telegram';
  providerUserId: string;
  providerUsername?: string;
  providerEmail?: string;
  verifiedEmail?: boolean;
  linkedAt: string;
  lastAuthenticatedAt?: string;
}

export interface CommunityConnection {
  id: string;
  communityId: string;
  platform: 'discord' | 'telegram';
  externalChatId: string;
  externalChatName: string;
  externalChatTitle?: string;
  connectionStatus: string;
  botInstalled: boolean;
  permissionsVerified: boolean;
  permissions?: string[];
  connectedBy?: string;
  connectedAt: string;
  lastVerifiedAt?: string;
  lastCheckedAt?: string;
}

export interface ExternalMembership {
  id: string;
  platform: 'discord' | 'telegram';
  externalChatId: string;
  externalUserId: string;
  communityId: string;
  userId?: string;
  status: MembershipStatus;
  verificationMethod?: VerificationMethod;
  lastVerifiedAt: string;
}

export interface MembershipEntryTicket {
  id: string;
  tokenHash: string;
  platform: 'telegram' | 'discord';
  externalUserId: string;
  externalChatId: string;
  communityId: string;
  userId?: string;
  status: 'active' | 'used' | 'revoked' | 'expired';
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
}

export interface DiscoveredUnintegratedGuild {
  guildId: string;
  guildName: string;
  reason: 'not_linked' | 'bot_not_installed' | 'integration_inactive';
}

export type RequestStatus =
  | 'draft'
  | 'open'
  | 'receiving_offers'
  | 'matched'
  | 'in_progress'
  | 'completed'
  | 'closed'
  | 'disputed';

export interface NeedSignalRequest {
  id: string;
  communityId: string;
  creatorId: string;
  title: string;
  description: string;
  category: string;
  skillsRequired: string[];
  priority: 'low' | 'medium' | 'high' | 'urgent';
  deadline: string;
  status: RequestStatus;
  visibility: 'community' | 'cross_community' | 'public';
  allowedCommunityIds?: string[];
  assignedOfferId?: string;
  assignedMemberId?: string;
  createdAt: string;
  updatedAt: string;
  statusNotes?: string;
}

export interface Offer {
  id: string;
  requestId: string;
  communityId: string;
  memberId: string;
  proposedHelp: string;
  skills: string[];
  experienceDescription: string;
  availability: string;
  estimatedHours: number;
  portfolioLinks: string[];
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

export interface ExpertProfile {
  id: string;
  communityId: string;
  memberId: string;
  declaredSkills: string[];
  verifiedSpecialties: string[];
  experienceBio: string;
  availableHoursPerWeek: number;
  assistanceCategories: string[];
  availableSlots: string[];
  totalConsultations: number;
}

export interface Appointment {
  id: string;
  communityId: string;
  expertProfileId: string;
  memberId: string;
  requestedSlot: string;
  topic: string;
  status: 'requested' | 'confirmed' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface Poll {
  id: string;
  communityId: string;
  creatorId: string;
  question: string;
  questionAr?: string;
  alternatives: { id: string; text: string; votes: string[] }[];
  status: 'open' | 'closed';
  winningAlternativeId?: string;
  createdAt: string;
  executionPlanId?: string;
}

export interface ExecutionPlan {
  id: string;
  communityId: string;
  sourcePollId: string;
  title: string;
  agreedOutcome: string;
  leadOwnerId: string;
  deadline: string;
  tasks: PlanTask[];
  status: 'draft' | 'in_progress' | 'verified_complete';
  createdAt: string;
}

export interface PlanTask {
  id: string;
  planId?: string;
  requestId?: string;
  communityId: string;
  title: string;
  description: string;
  expectedOutput: string;
  outputExpected?: string;
  acceptanceCriteria: string;
  assigneeId?: string;
  deadline: string;
  status: 'todo' | 'in_progress' | 'under_review' | 'completed';
  checklist: { id: string; item: string; completed: boolean }[];
  evidenceIds: string[];
  deliverableUrl?: string;
  rewardRecognition?: string;
  createdAt: string;
}

export interface Commitment {
  id: string;
  communityId: string;
  agreedWhat: string;
  committedById: string;
  expectingDeliveryId: string;
  relatedRequestId?: string;
  deadline: string;
  status: 'active' | 'fulfilled' | 'disputed' | 'rescheduled';
  history: { timestamp: string; note: string; authorId: string }[];
  createdAt: string;
}

export interface TaskHandoff {
  id: string;
  communityId: string;
  taskId: string;
  previousOwnerId: string;
  nextOwnerId: string;
  contextNotes: string;
  transferredEvidence: string[];
  accepted: boolean;
  transferredAt: string;
}

export interface Intent {
  id: string;
  communityId: string;
  memberId: string;
  intentType: 'volunteer' | 'attend_event' | 'help_request' | 'join_challenge';
  targetTitle: string;
  targetId: string;
  status: 'declared' | 'converted' | 'withdrawn';
  createdAt: string;
}

export interface Contribution {
  id: string;
  communityId: string;
  memberId: string;
  categoryId: string;
  title: string;
  description: string;
  relatedTaskId?: string;
  relatedRequestId?: string;
  evidence: {
    id: string;
    type: 'link' | 'file' | 'note';
    url: string;
    description: string;
    submittedAt: string;
  }[];
  submissionDate: string;
  createdAt?: string;
  reviewStatus: 'pending' | 'verified' | 'rejected' | 'revision_requested' | 'disputed';
  reviewerId?: string;
  decisionReason?: string;
  revisionHistory?: { timestamp: string; actorId: string; status: string; note: string; evidenceUrls?: string[] }[];
  lockedAt?: string;
  firstPartyConfirmed: boolean;
  secondPartyConfirmed: boolean;
  secondPartyId?: string;
  sharingValidity: boolean;
}

export interface MutualAttestation {
  id: string;
  communityId: string;
  relatedObjective: string;
  partyOneId: string;
  partyOneConfirmed: boolean;
  partyOneStatement: string;
  partyTwoId: string;
  partyTwoConfirmed: boolean;
  partyTwoStatement: string;
  evidenceLinks: string[];
  status: 'agreed' | 'disputed' | 'pending';
  resolutionNotes?: string;
  createdAt: string;
}

export interface Dispute {
  id: string;
  communityId: string;
  contributionId: string;
  filedById: string;
  reason: string;
  evidenceLinks: string[];
  assignedReviewerId?: string;
  status: 'open' | 'investigating' | 'resolved' | 'appealed';
  resolutionNotes?: string;
  auditTrail: { timestamp: string; action: string; actorId: string }[];
  createdAt: string;
}

export interface OutcomeRecord {
  id: string;
  communityId: string;
  objective: string;
  participatingMemberIds: string[];
  deliveredResult: string;
  confirmationStatus: 'verified' | 'pending' | 'disputed';
  evidenceUrls: string[];
  date: string;
  shareable: boolean;
}

export type PortfolioVerificationStatus = 'personal_entry' | 'submitted' | 'verified' | 'rejected';

export interface OutcomePortfolioItem {
  id: string;
  userId: string;
  outcomeRecordId: string;
  title: string;
  roleDescription: string;
  communityName: string;
  featured: boolean;
  isPublic: boolean;
  description?: string;
  evidenceUrl?: string;
  entryDate?: string;
  category?: 'project' | 'helped_someone' | 'event' | 'community_contribution' | 'skill_applied' | 'other';
  verificationStatus?: PortfolioVerificationStatus;
  createdAt?: string;
}

export interface PersonalGoalStep {
  id: string;
  title: string;
  done: boolean;
  completedAt?: string;
}

export interface PersonalGoal {
  id: string;
  userId: string;
  title: string;
  description?: string;
  targetDate?: string;
  status: 'active' | 'completed' | 'archived';
  steps: PersonalGoalStep[];
  progressPct: number;
  notes?: string;
  evidenceUrl?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface KnowledgeArticle {
  id: string;
  communityId: string;
  title: string;
  titleAr?: string;
  content: string;
  category: string;
  authorId: string;
  createdAt: string;
  lastReviewedDate: string;
  reviewDueIntervalDays: number;
  version: number;
  status: 'current' | 'needs_review' | 'superseded';
  sources: { title: string; url: string; context: string }[];
  supersededById?: string;
}

export interface TrustedSourceCard {
  id: string;
  communityId: string;
  factualClaim: string;
  primarySource: string;
  sourceContext: string;
  reviewerId: string;
  reviewedDate: string;
  uncertaintyNotes?: string;
  isCurrent: boolean;
}

export type LinkType =
  | 'link_1_ranking'
  | 'link_3_thanks'
  | 'link_4_confirmable'
  | 'link_5_portable_card'
  | 'link_6_owner_dashboard'
  | 'link_7_bounties'
  | 'link_8_approval_rules'
  | 'link_9_help_request'
  | 'link_10_service_offer'
  | 'link_11_booking'
  | 'link_12_rsvp'
  | 'link_13_checklist'
  | 'link_14_evidence'
  | 'link_15_decision'
  | 'link_16_knowledge_source'
  | 'link_17_onboarding'
  | 'link_18_task_card'
  | 'link_19_status_update'
  | 'link_20_multi_community'
  | 'link_21_attendance'
  | 'link_22_single_contribution'
  | 'link_23_referral'
  | 'link_24_issue_report'
  | 'link_25_audience_expiry'
  | 'link_26_outcome_report'
  | 'hub_multipurpose';

export interface CommunityLink {
  id: string;
  communityId: string;
  linkType: LinkType;
  slug: string;
  title: string;
  description: string;
  targetEntityId?: string;
  audience: 'public' | 'members_only' | 'role_restricted';
  requiredRole?: UserRole;
  expiresAt?: string;
  maxUses?: number;
  isRevoked: boolean;
  referralCode?: string;
  requireInviteCode?: boolean;
  stats: {
    visits: number;
    starts: number;
    submissions: number;
    completions: number;
    verifiedOutcomes: number;
  };
  createdAt: string;
}

export interface CommunityEvent {
  id: string;
  communityId: string;
  title: string;
  description: string;
  date: string;
  location: string;
  rsvps: { userId: string; timestamp: string }[];
  confirmedAttendees: { userId: string; confirmedAt: string; evidenceNote?: string }[];
}

export interface AgentKitWorkflow {
  id: string;
  communityId: string;
  scopeKey?: string;
  name: string;
  nameAr?: string;
  trigger: 'new_member' | 'new_request' | 'evidence_submitted' | 'task_overdue' | 'inactivity_detected';
  conditions: string;
  allowedActions: string[];
  requiresHumanApproval: boolean;
  status: 'active' | 'paused';
  executionCount: number;
  lastExecutedAt?: string;
  actionLog: { timestamp: string; action: string; outcome: string }[];
}

export interface MiniAppTestRun {
  id: string;
  appName: string;
  appVersion: string;
  testedAt: string;
  testerId: string;
  testEnvironment: 'telegram_web' | 'telegram_mobile_ios' | 'telegram_mobile_android';
  checks: {
    name: string;
    passed: boolean;
    evidence: string;
  }[];
  knownLimitations: string[];
  status: 'passed' | 'warning' | 'failed';
}

export interface DiscordCommandTest {
  id: string;
  commandName: string;
  testedRole: UserRole;
  simulationInput: string;
  expectedResult: string;
  actualResult: string;
  passed: boolean;
  executedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  communityId: string;
  title: string;
  message: string;
  linkUrl: string;
  type: 'request' | 'offer' | 'task' | 'review' | 'dispute' | 'event' | 'knowledge';
  read: boolean;
  channelAttempts: {
    inApp: boolean;
    discord: boolean;
    telegram: boolean;
  };
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  communityId: string;
  actorId: string;
  action: string;
  details: string;
  timestamp: string;
}

export type DataMode = 'demo' | 'production';

export interface IdentityChallenge {
  id: string;
  code: string;
  userId: string;
  platform: 'discord' | 'telegram';
  createdAt: string;
  expiresAt: string;
  isUsed: boolean;
}

export interface GroupConnectionChallenge {
  id: string;
  code: string;
  communityId: string;
  createdBy: string;
  platform: 'discord' | 'telegram';
  createdAt: string;
  expiresAt: string;
  isUsed: boolean;
}

export interface OwnerActionItem {
  id: string;
  priority: 'urgent' | 'high' | 'medium';
  title: string;
  description: string;
  category: 'request' | 'offer' | 'review' | 'dispute' | 'task' | 'knowledge' | 'integration';
  actionType: string;
  targetId: string;
  createdAt: string;
}

export interface IntegrationCheckResult {
  platform: 'discord' | 'telegram';
  configured: boolean;
  status: 'not_configured' | 'unverified' | 'connected' | 'error';
  botUsername?: string;
  botId?: string;
  botName?: string;
  details: string;
  inviteUrl?: string;
  webhookUrl?: string;
  webhookActive?: boolean;
  pendingUpdateCount?: number;
  lastErrorMessage?: string;
  lastErrorDate?: number;
  botInGroup?: boolean;
  permissionsValid?: boolean;
  permissions?: string[];
  missingPermissions?: string[];
  commandsRegistered?: number;
  allowedUpdates?: string[];
  missingAllowedUpdates?: string[];
  readiness?: BotReadinessChecklist;
  channels?: { id: string; name: string; type: number }[];
  checkedAt: string;
}

// -------------------------------------------------------------
// COMMUNITY OS — MONETIZATION, SUBSCRIPTIONS & VIRAL GROWTH
// -------------------------------------------------------------

export type PlanTier = 'free' | 'pro';

export type SubscriptionStatus =
  | 'draft'
  | 'pending_payment'
  | 'payment_verification'
  | 'active'
  | 'pending'
  | 'past_due'
  | 'canceled'
  | 'expired'
  | 'suspended';

export type PaymentProvider = 'whop' | 'gumroad' | 'manual';
export type PaymentStatus = 'paid' | 'failed' | 'refunded' | 'disputed' | 'pending' | 'free';
export type BillingInterval = 'month' | 'year' | 'one_time' | 'unknown';
export type BillingType = 'renewal' | 'one_time' | 'unknown';
export type PriceSource = 'whop_live' | 'fallback_unverified' | 'unavailable' | 'fixed_free';

export interface MoneyAmount {
  /** Integer minor units (e.g. cents for USD, yen for JPY, fils for KWD) */
  minorUnits: number;
  /** Uppercase ISO 4217 currency code */
  currency: string;
  /** Decimal precision for this currency */
  decimals: number;
  /** Exact major-unit numeric representation for display/reporting */
  decimalAmount: number;
  /** Locale-independent formatted string */
  formatted: string;
}

export interface CanonicalBillingTarget {
  communityId: string;
  scopeKey?: string;
  canonicalKey: string;
  platform: 'community' | 'discord' | 'telegram';
  externalId?: string;
}

export interface PlanPricingModel {
  planId: string;
  status: 'live' | 'fallback_configured' | 'unavailable';
  priceSource: PriceSource;
  billingType: BillingType;
  billingInterval: BillingInterval;
  billingPeriodDays: number | null;
  amount: number | null;
  minorUnits: number | null;
  currency: string | null;
  decimals: number | null;
  /** Legacy numeric field retained strictly when currency is USD and amount is known; null otherwise. */
  priceMonthlyUsd: number | null;
  formattedPrice: string;
  checkoutUrl: string;
  productUrl: string;
  fetchedAt?: string;
  lastKnownAt?: string;
  error?: string;
}

export interface CommunitySubscription {
  id: string;
  communityId: string;
  scopeKey?: string;
  scopePlatform?: 'community' | 'discord' | 'telegram';
  scopeExternalId?: string;
  scopeLabel?: string;
  tier: PlanTier;
  status: SubscriptionStatus;
  provider: PaymentProvider;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  providerPaymentId?: string;
  providerInvoiceId?: string;
  providerCheckoutConfigId?: string;
  providerPlanId?: string;
  lastVerifiedProviderState?: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  gracePeriodStart?: string;
  gracePeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  cancelRequestedAt?: string;
  providerCanceledAt?: string;
  canceledAt?: string;
  /** Historical paid amount in major units (never overwritten by advertised plan price) */
  amountUsd: number;
  /** Historical paid amount in integer minor units */
  paidAmountMinorUnits?: number;
  /** Historical paid currency (uppercase ISO 4217) */
  paidCurrency?: string;
  currency: string;
  billingInterval: BillingInterval;
  billingType?: BillingType;
  lastPaymentEventId?: string;
  lastPaymentAt?: string;
  lastPaymentEventAt?: string;
  lastPaymentStatus?: PaymentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BillingTargetSummary {
  scopeKey: string;
  platform: 'community' | 'discord' | 'telegram';
  communityId: string;
  communityName: string;
  externalId?: string;
  label: string;
  tier: PlanTier;
  status: SubscriptionStatus;
  priceMonthlyUsd: number | null;
  advertisedAmount?: number | null;
  currency: string;
  billingInterval?: BillingInterval;
  billingType?: BillingType;
  mamUsed: number;
  mamLimit: number;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string;
  providerSubscriptionId?: string;
  paused?: boolean;
  connected?: boolean;
  lastPaymentStatus?: PaymentStatus;
  lastPaymentAmountUsd?: number | null;
  lastPaymentMinorUnits?: number;
  lastPaymentCurrency?: string;
}

export interface PlanEntitlements {
  tier: PlanTier;
  name: string;
  priceMonthlyUsd: number | null;
  priceSource?: PriceSource;
  currency?: string;
  billingInterval?: BillingInterval;
  billingType?: BillingType;
  maxMonthlyActiveMembers: number;
  maxDiscordServers: number;
  maxTelegramGroups: number;
  maxCommunities: number;
  advancedAutomations: boolean;
  scheduledPublishing: boolean;
  advancedAnalytics: boolean;
  advancedTrustGraph: boolean;
  communityShieldAdvanced: boolean;
  customBranding: boolean;
  apiWebhooksAuditLogs: boolean;
  advancedWorkflowsPermissions: boolean;
  showPoweredByBadge: boolean;
  customChallenges: boolean;
  customBadges: boolean;
  advancedGamificationAnalytics: boolean;
}

export interface BillingWorkspace {
  id: string;
  ownerUserId: string;
  tier: PlanTier;
  status: SubscriptionStatus;
  provider: PaymentProvider;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  providerPlanId?: string;
  amountUsd: number;
  currency: string;
  billingInterval: BillingInterval;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt?: string;
  gracePeriodStart?: string;
  gracePeriodEnd?: string;
  lastPaymentEventId?: string;
  lastPaymentAt?: string;
  lastPaymentEventAt?: string;
  lastPaymentStatus?: PaymentStatus;
  communityMode: 'unified' | 'separate';
  activeTelegramGroupIds: string[];
  activeDiscordServerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface MonthlyActiveMemberEntry {
  id: string;
  workspaceId: string;
  ownerUserId: string;
  monthKey: string;
  identityKey: string;
  userId?: string;
  platform: 'web' | 'telegram' | 'discord';
  externalUserId?: string;
  communityId?: string;
  scopeKey?: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface MonthlyActiveWarning {
  id: string;
  workspaceId: string;
  monthKey: string;
  thresholdPct: number;
  sentAt: string;
}

export interface WorkspaceSummary {
  workspace: BillingWorkspace;
  effectiveTier: PlanTier;
  monthKey: string;
  mamUsed: number;
  mamLimit: number;
  mamPercentage: number;
  mamWarningReached: boolean;
  mamLimitReached: boolean;
  telegramGroupsUsed: number;
  telegramGroupsLimit: number;
  discordServersUsed: number;
  discordServersLimit: number;
  communitiesUsed: number;
  communitiesLimit: number;
  freeWorkspacesUsedTotal?: number;
  freeSlotsRemaining?: number;
  overFreeCap: {
    mam: boolean;
    telegramGroups: boolean;
    discordServers: boolean;
    communities: boolean;
    any: boolean;
  };
  pausedTelegramGroupIds: string[];
  pausedDiscordServerIds: string[];
}

export interface PaymentWebhookEvent {
  id: string;
  provider: PaymentProvider;
  eventId: string;
  eventType: string;
  communityId?: string;
  scopeKey?: string;
  providerSubscriptionId?: string;
  providerPaymentId?: string;
  providerInvoiceId?: string;
  providerCheckoutConfigId?: string;
  providerRefundId?: string;
  providerDisputeId?: string;
  amountUsd?: number;
  amountMinorUnits?: number;
  currency?: string;
  currencyDecimals?: number;
  paymentStatus?: PaymentStatus;
  payload: any;
  processed: boolean;
  processedAt?: string;
  error?: string;
  receivedAt: string;
}

export interface PaymentHistoryItem {
  id: string;
  eventId: string;
  eventType: string;
  category?: 'payment' | 'refund' | 'dispute' | 'subscription' | 'failed' | 'pending';
  provider: PaymentProvider;
  communityId: string;
  scopeKey: string;
  status: PaymentStatus;
  amountUsd: number | null;
  amountMinorUnits?: number | null;
  decimalAmount?: number | null;
  formattedAmount?: string;
  currency: string;
  providerPaymentId?: string;
  providerSubscriptionId?: string;
  occurredAt: string;
  note?: string;
}

export interface ReferralRecord {
  id: string;
  referralCode: string;
  communityId: string;
  referrerUserId: string;
  referredUserId?: string;
  convertedUserIds?: string[];
  targetType: 'platform' | 'community' | 'challenge' | 'request' | 'task' | 'passport';
  targetId?: string;
  clicksCount: number;
  conversionsCount: number;
  createdAt: string;
  lastClickedAt?: string;
}

export type AnnouncementDeliveryState = 'sent' | 'skipped_not_configured' | 'error';

export interface CommunityAnnouncement {
  id: string;
  communityId: string;
  authorId: string;
  title: string;
  message: string;
  category: 'update' | 'urgent' | 'bounty' | 'event';
  pinned: boolean;
  channels: {
    inApp: boolean;
    discord: boolean;
    telegram: boolean;
  };
  deliveryStatus: {
    inApp: AnnouncementDeliveryState;
    discord: AnnouncementDeliveryState;
    telegram: AnnouncementDeliveryState;
    discordError?: string;
    telegramError?: string;
  };
  createdAt: string;
}

export interface CommunityInviteCode {
  id: string;
  communityId: string;
  code: string;
  createdBy: string;
  roleAssigned: UserRole;
  maxUses: number;
  usesCount: number;
  expiresAt?: string;
  isRevoked: boolean;
  requireGroupVerification?: boolean;
  createdAt: string;
}

export interface ModerationAction {
  id: string;
  communityId: string;
  targetUserId: string;
  actorId: string;
  action: 'warn' | 'suspend' | 'reinstate' | 'remove';
  reason: string;
  createdAt: string;
}

export type PendingCheckoutStatus = 'pending' | 'completed' | 'expired' | 'canceled' | 'invalidated';

export interface PendingCheckout {
  id: string;
  communityId: string;
  scopeKey?: string;
  scopePlatform?: 'community' | 'discord' | 'telegram';
  scopeExternalId?: string;
  billingWorkspaceId?: string;
  ownerUserId?: string;
  userId: string;
  planId: string;
  provider: PaymentProvider;
  checkoutUrl: string;
  whopCheckoutConfigId?: string;
  status: PendingCheckoutStatus;
  invalidatedReason?: string;
  createdAt: string;
  expiresAt: string;
  completedAt?: string;
}

export interface ScheduledPost {
  id: string;
  communityId: string;
  scopeKey?: string;
  authorId: string;
  title: string;
  message: string;
  channels: {
    inApp: boolean;
    discord: boolean;
    telegram: boolean;
  };
  scheduledFor: string;
  status: 'scheduled' | 'processing' | 'published' | 'partially_published' | 'retry_scheduled' | 'failed' | 'canceled';
  processingStartedAt?: string;
  claimId?: string;
  attempts?: number;
  maxAttempts?: number;
  nextRetryAt?: string;
  deliveryStatus?: {
    inApp?: 'sent' | 'skipped_not_configured' | 'error';
    discord?: 'sent' | 'skipped_not_configured' | 'error';
    telegram?: 'sent' | 'skipped_not_configured' | 'error';
    discordError?: string;
    telegramError?: string;
  };
  publishedAt?: string;
  error?: string;
  createdAt: string;
}

export interface CommunityApiKey {
  id: string;
  communityId: string;
  scopeKey?: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: ('read' | 'write' | 'webhooks')[];
  createdBy: string;
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
}

export interface OutboundWebhook {
  id: string;
  communityId: string;
  scopeKey?: string;
  name: string;
  url: string;
  secretHash: string;
  events: string[];
  active: boolean;
  createdBy: string;
  createdAt: string;
  lastTriggeredAt?: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  communityId: string;
  eventType: string;
  statusCode?: number;
  success: boolean;
  error?: string;
  deliveredAt: string;
}

export interface BotConversationState {
  id: string;
  platform: 'discord' | 'telegram';
  externalUserId: string;
  chatId: string;
  communityId?: string;
  flow: string;
  step: string;
  payload: Record<string, any>;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface BotInteractionLog {
  id: string;
  platform: 'discord' | 'telegram';
  communityId?: string;
  externalUserId?: string;
  userId?: string;
  chatId?: string;
  interactionType: 'command' | 'callback' | 'modal' | 'select' | 'message' | 'membership' | 'test_message' | 'webhook';
  actionName: string;
  status: 'ok' | 'rejected' | 'error';
  errorMessage?: string;
  latencyMs?: number;
  metadata?: Record<string, any>;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Community Experience & Gamification Layer
// ---------------------------------------------------------------------------

export interface CommunityExperienceSettings {
  id: string;
  communityId: string;
  enabled: boolean;
  timezone: string; // IANA timezone e.g. 'UTC', 'Asia/Riyadh'
  enableCheckIn: boolean;
  enableDailyQuest: boolean;
  enableLeaderboard: boolean;
  defaultLeaderboardOptIn: boolean; // false = strict opt-in
  enableChallenges: boolean;
  enableBadges: boolean;
  enableTeamCompetitions: boolean;
  enableKudos: boolean;
  enableMeetSomeone: boolean;
  enableQotd: boolean;
  skillOfTheWeek?: string;
  skillOfTheWeekReason?: string;
  activeQotdPrompt?: string;
  activeQotdPromptAr?: string;
  featuredMemoryIds?: string[];
  updatedAt: string;
}

export interface DailyCheckIn {
  id: string;
  communityId: string;
  userId: string;
  dateKey: string; // YYYY-MM-DD in community timezone
  streakCount: number;
  longestStreak: number;
  note?: string;
  createdAt: string;
}

export interface DailyQuestCompletion {
  id: string;
  communityId: string;
  userId: string;
  dateKey: string;
  questKey: string;
  questTitle: string;
  questTitleAr?: string;
  linkedEntityType: 'task' | 'offer' | 'contribution' | 'qotd' | 'checkin';
  linkedEntityId?: string;
  verifiedAt: string;
}

export interface QuestionPrompt {
  id: string;
  communityId: string;
  dateKey: string;
  prompt: string;
  promptAr?: string;
  createdBy: string;
  createdAt: string;
}

export interface QuestionResponse {
  id: string;
  communityId: string;
  promptId: string;
  dateKey: string;
  userId: string;
  answer: string;
  createdAt: string;
}

export type KudosCategory = 'helpful' | 'mentor' | 'builder' | 'reviewer';
export type KudosLinkedEntityType = 'contribution' | 'task' | 'request' | 'offer' | 'outcome';

export interface KudosRecord {
  id: string;
  communityId: string;
  fromUserId: string;
  toUserId: string;
  linkedEntityType: KudosLinkedEntityType;
  linkedEntityId: string;
  category: KudosCategory;
  message: string;
  createdAt: string;
}

export interface SmallWinRecord {
  id: string;
  communityId: string;
  userId: string;
  title: string;
  domain: string;
  context?: string;
  linkedUrl?: string;
  createdAt: string;
}

export type ChallengeMode = 'individual' | 'collective' | 'team';
export type ChallengeSchedule = 'daily' | 'weekly' | 'monthly' | 'custom';
export type ChallengeMetric =
  | 'verified_contributions'
  | 'completed_tasks'
  | 'accepted_offers'
  | 'kudos_given'
  | 'check_ins';

export interface CommunityChallenge {
  id: string;
  communityId: string;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  mode: ChallengeMode;
  schedule: ChallengeSchedule;
  metric: ChallengeMetric;
  targetCount: number;
  startDate: string;
  endDate: string;
  status: 'active' | 'completed' | 'archived';
  isProFeature?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface ChallengeParticipant {
  id: string;
  challengeId: string;
  communityId: string;
  userId: string;
  teamId?: string;
  joinedAt: string;
}

export interface CommunityTeam {
  id: string;
  communityId: string;
  name: string;
  nameAr?: string;
  color: string;
  memberIds: string[];
  createdBy: string;
  createdAt: string;
}

export type BadgeCriteriaType =
  | 'first_checkin'
  | 'streak_3'
  | 'streak_7'
  | 'first_verified_contribution'
  | 'five_verified_contributions'
  | 'task_finisher'
  | 'helper_offers_3'
  | 'kudos_giver_3'
  | 'kudos_receiver_5'
  | 'qotd_regular_5'
  | 'manual_award'
  | 'challenge_winner';

export interface CustomBadgeDefinition {
  id: string;
  communityId: string;
  badgeKey: string;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  icon: string;
  criteriaType: BadgeCriteriaType;
  threshold?: number;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export interface EarnedBadge {
  id: string;
  communityId: string;
  userId: string;
  badgeKey: string;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  icon: string;
  criteriaType: BadgeCriteriaType;
  tierSource: 'core' | 'custom_pro';
  awardedAt: string;
  periodKey?: string;
}

export interface MemberExperiencePreference {
  id: string;
  communityId: string;
  userId: string;
  leaderboardOptIn: boolean;
  meetSomeoneOptIn: boolean;
  publicCardsOptIn: boolean;
  preferredTopics: string[];
  updatedAt: string;
}

export interface MeetMatch {
  id: string;
  communityId: string;
  weekKey: string;
  userOneId: string;
  userTwoId: string;
  sharedSkills: string[];
  reason: string;
  reasonAr?: string;
  userOneAccepted: boolean;
  userTwoAccepted: boolean;
  status: 'suggested' | 'awaiting_partner' | 'matched' | 'declined';
  createdAt: string;
  matchedAt?: string;
}

export interface LeaderboardEntrySummary {
  userId: string;
  userName: string;
  avatar?: string;
  rank: number;
  score: number;
  verifiedContributions: number;
  completedTasks: number;
  acceptedOffers: number;
  agreedAttestations: number;
  kudosReceived: number;
  dailyQuestsCompleted: number;
  teamId?: string;
  teamName?: string;
  skills: string[];
}

export interface EnrichedChallengeSummary {
  challenge: CommunityChallenge;
  participantCount: number;
  joined: boolean;
  myTeamId?: string;
  currentProgress: number;
  myProgress: number;
  progressPct: number;
  teamStandings?: Array<{
    teamId: string;
    teamName: string;
    teamColor: string;
    score: number;
    memberCount: number;
  }>;
}

export interface CommunityExperienceState {
  communityId: string;
  dateKey: string;
  weekKey: string;
  isPro: boolean;
  settings: CommunityExperienceSettings;
  myCheckInToday: DailyCheckIn | null;
  myStreakCount: number;
  myLongestStreak: number;
  totalCheckInsAllTime: number;
  todaysQuest: {
    questKey: string;
    title: string;
    titleAr: string;
    description: string;
    descriptionAr: string;
    linkedEntityType: 'task' | 'offer' | 'contribution' | 'qotd' | 'checkin';
    linkedEntityId?: string;
    completed: boolean;
    verifiedAt?: string;
    autoEligible: boolean;
  };
  myPreferences: MemberExperiencePreference;
  weeklyRecap: {
    weekKey: string;
    verifiedContributions: number;
    completedTasks: number;
    acceptedOffers: number;
    kudosReceived: number;
    kudosGiven: number;
    checkInsThisWeek: number;
    dailyQuestsCompleted: number;
    qotdAnswered: number;
    badgesEarnedTotal: number;
  };
  impactCounter: {
    verifiedOutcomes: number;
    verifiedContributions: number;
    completedTasks: number;
    acceptedHelpOffers: number;
    kudosExchanged: number;
    activeChallengesCount: number;
    totalBadgesAwarded: number;
  };
  skillOfTheWeek: {
    skill: string;
    reason: string;
    openRequestsCount: number;
    matchingExpertsCount: number;
  };
  contributionOfTheWeek: {
    id: string;
    title: string;
    description: string;
    memberId: string;
    memberName: string;
    submissionDate: string;
    categoryName: string;
  } | null;
  smallWins: Array<{
    id: string;
    kind: 'contribution' | 'task' | 'badge' | 'kudos' | 'streak' | 'challenge' | 'member_win';
    title: string;
    titleAr: string;
    subtitle: string;
    subtitleAr: string;
    userId: string;
    userName: string;
    domain?: string;
    linkedUrl?: string;
    timestamp: string;
  }>;
  communityMemory: Array<{
    id: string;
    kind: 'outcome' | 'knowledge';
    title: string;
    summary: string;
    date: string;
    authorOrParticipants: string;
  }>;
  memberMilestones: Array<{
    id: string;
    title: string;
    titleAr: string;
    achievedAt: string;
    category: 'badge' | 'streak' | 'outcome' | 'endorsement';
  }>;
  unclaimedTasks: Array<{
    id: string;
    title: string;
    description: string;
    deadline: string;
    rewardRecognition?: string;
  }>;
  helpRadar: Array<{
    id: string;
    title: string;
    priority: string;
    skillsRequired: string[];
    offersCount: number;
    createdAt: string;
  }>;
  leaderboard: {
    weekly: LeaderboardEntrySummary[];
    allTime: LeaderboardEntrySummary[];
    optedInCount: number;
    myRankWeekly: number | null;
  };
  challenges: EnrichedChallengeSummary[];
  teams: CommunityTeam[];
  badgeCatalog: Array<{
    badgeKey: string;
    title: string;
    titleAr: string;
    description: string;
    descriptionAr: string;
    icon: string;
    criteriaType: BadgeCriteriaType;
    tierSource: 'core' | 'custom_pro';
    earned: boolean;
    awardedAt?: string;
    earnedCountInCommunity: number;
  }>;
  myEarnedBadges: EarnedBadge[];
  recentEarnedBadges: Array<EarnedBadge & { userName: string }>;
  kudosWall: Array<KudosRecord & { fromUserName: string; toUserName: string; linkedEntityTitle: string }>;
  kudosLinkableEntities: Array<{
    type: KudosLinkedEntityType;
    id: string;
    title: string;
    recipientUserId: string;
    recipientName: string;
  }>;
  qotd: {
    prompt: QuestionPrompt;
    myResponse: QuestionResponse | null;
    responses: Array<QuestionResponse & { userName: string }>;
  };
  meetSomeone: {
    optedIn: boolean;
    optInMembersCount: number;
    currentMatch: {
      id: string;
      weekKey: string;
      status: MeetMatch['status'];
      sharedSkills: string[];
      reason: string;
      reasonAr?: string;
      iAccepted: boolean;
      partnerAccepted: boolean;
      partnerId: string;
      partnerName: string;
      partnerBio?: string;
      partnerSkills: string[];
      partnerDiscord?: string;
      partnerTelegram?: string;
    } | null;
  };
  ownerAnalytics?: {
    activeCheckInMembersThisWeek: number;
    avgStreakLength: number;
    kudosParticipationRatePct: number;
    qotdParticipationCountThisWeek: number;
    challengeCompletionCount: number;
    optInLeaderboardCount: number;
    optInMeetSomeoneCount: number;
    proEngagementRetentionScore: number;
  };
}




