// Community OS — Personal Value & Organic Growth Engine Type Definitions
// Enforces explicit scope separation: personal | public | community

export type ResourceScope = 'personal' | 'public' | 'community';

export type PersonalIntentMode = 'build' | 'learn' | 'help' | 'discover' | 'connect' | 'play';

export type TimeBudgetMinutes = 5 | 15 | 30;

export type DiscoveryCategory =
  | 'people'
  | 'projects'
  | 'rooms'
  | 'challenges'
  | 'exchange'
  | 'ideas'
  | 'feedback'
  | 'skills'
  | 'resources';

export interface PersonalPreferences {
  intents: PersonalIntentMode[];
  interests: string[];
  targetSkills: string[];
  timeBudget: TimeBudgetMinutes;
  hiddenDiscoveryCategories: DiscoveryCategory[];
  onboardingCompletedAt?: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 1. OPEN PROJECTS (with Fork/Remix & Attribution)
// ---------------------------------------------------------------------------
export interface ProjectStep {
  id: string;
  title: string;
  done: boolean;
  milestone?: string;
  completedAt?: string;
}

export interface ProjectLink {
  id: string;
  label: string;
  url: string;
  kind?: 'repo' | 'demo' | 'doc' | 'design' | 'file' | 'other';
}

export interface ProjectProgressEntry {
  id: string;
  authorId: string;
  note: string;
  createdAt: string;
}

export interface OpenProject {
  id: string;
  ownerId: string;
  scope: ResourceScope; // 'personal' | 'public' | 'community'
  communityId?: string;
  title: string;
  summary: string;
  goal: string;
  tags: string[];
  status: 'draft' | 'active' | 'paused' | 'seeking_help' | 'completed' | 'archived';
  steps: ProjectStep[];
  links: ProjectLink[];
  progressLog: ProjectProgressEntry[];
  collaboratorIds: string[];
  helpRequestNote?: string;
  // Fork / Remix lineage with credit
  parentProjectId?: string;
  rootProjectId?: string;
  originalAuthorId?: string;
  forkCount: number;
  // Cross-module links
  sourceIdeaId?: string;
  sourceRoomId?: string;
  promotedToPortfolioId?: string;
  promotedToChallengeId?: string;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 2. OPEN ROOMS (Priority #1 Organic Growth Engine)
// ---------------------------------------------------------------------------
export type OpenRoomType =
  | 'help_decide'
  | 'review_work'
  | 'improve_idea'
  | 'quick_vote'
  | 'brainstorm';

export interface OpenRoomOption {
  id: string;
  label: string;
  description?: string;
  url?: string;
  voteCount: number;
}

export interface OpenRoomVote {
  id: string;
  voterKey: string; // 'user:<id>' or 'guest:<sha256(token)>'
  userId?: string;
  optionId: string;
  reason?: string;
  createdAt: string;
}

export interface OpenRoomResponse {
  id: string;
  authorId?: string;
  authorName: string;
  body: string;
  kind: 'feedback' | 'suggestion' | 'step' | 'idea' | 'collab_offer' | 'vote_note';
  resourceUrl?: string;
  isHighlighted?: boolean;
  createdAt: string;
}

export interface OpenRoom {
  id: string;
  ownerId: string;
  scope: ResourceScope; // 'public' | 'personal' | 'community'
  communityId?: string;
  type: OpenRoomType;
  title: string;
  question: string;
  description?: string;
  materialUrl?: string;
  options: OpenRoomOption[];
  votes: OpenRoomVote[];
  responses: OpenRoomResponse[];
  allowGuestVote: boolean;
  allowGuestComment: boolean;
  allowReason?: boolean;
  allowVoteChange?: boolean;
  resultsVisibility?: 'always' | 'after_vote' | 'after_close';
  status: 'draft' | 'open' | 'closed' | 'archived';
  expiresAt?: string;
  viewCount: number;
  shareClicks: number;
  referredUserIds: string[];
  promotedToProjectId?: string;
  promotedToIdeaId?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 3. SKILL PROOF LAB (4-level honest verification)
// ---------------------------------------------------------------------------
export type SkillProofStatus =
  | 'self_declared'
  | 'evidence_submitted'
  | 'peer_reviewed'
  | 'revision_requested'
  | 'verified';

export type SkillDomain =
  | 'design'
  | 'coding'
  | 'writing'
  | 'research'
  | 'marketing'
  | 'problem_analysis'
  | 'translation'
  | 'project_management';

export interface SkillLabPrompt {
  id: string;
  domain: SkillDomain;
  titleEn: string;
  titleAr: string;
  briefEn: string;
  briefAr: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  estimatedMinutes: number;
  deliverableHintEn: string;
  deliverableHintAr: string;
}

export interface SkillProofReview {
  id: string;
  reviewerId: string;
  reviewerName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  feedback: string;
  recommendsVerify: boolean;
  decision?: 'peer_approve' | 'request_revision' | 'reject' | 'verify';
  createdAt: string;
}

export interface SkillProofSubmission {
  id: string;
  userId: string;
  promptId?: string;
  sourceRelayChallengeId?: string;
  domain: SkillDomain;
  skillName: string;
  title: string;
  evidenceUrl?: string;
  explanation: string;
  status: SkillProofStatus;
  reviews: SkillProofReview[];
  isPublic: boolean;
  promotedToPortfolioId?: string;
  verifiedByUserId?: string;
  verifiedAt?: string;
  verificationHistory?: Array<{
    actorId: string;
    fromStatus: SkillProofStatus;
    toStatus: SkillProofStatus;
    reason: string;
    at: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 4. SKILL EXCHANGE (Non-monetary Offer <-> Need matching & collaboration)
// ---------------------------------------------------------------------------
export type ExchangeKind = 'offer' | 'need';

export interface SkillExchangeListing {
  id: string;
  userId: string;
  scope: ResourceScope; // 'public' | 'community'
  communityId?: string;
  kind: ExchangeKind;
  title: string;
  description: string;
  skills: string[];
  interests: string[];
  helpType:
    | 'skill'
    | 'service'
    | 'review'
    | 'mentoring'
    | 'consultation'
    | 'partner'
    | 'knowledge'
    | 'help'
    | 'project_collab'
    | 'coaching'
    | 'expert_opinion'
    | 'experience';
  availability: string;
  locationMode: 'remote' | 'local' | 'hybrid';
  location?: string;
  status: 'open' | 'matched' | 'in_progress' | 'completed' | 'closed';
  viewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SkillExchangeMatch {
  id: string;
  offerListingId: string;
  needListingId?: string;
  initiatorId: string;
  recipientId: string;
  message: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'disputed' | 'completed';
  mutualConsentAt?: string;
  outcomeSummary?: string;
  outcomeUrl?: string;
  initiatorCompletedAt?: string;
  recipientCompletedAt?: string;
  initiatorAddToPortfolio?: boolean;
  initiatorPortfolioIsPublic?: boolean;
  recipientAddToPortfolio?: boolean;
  recipientPortfolioIsPublic?: boolean;
  completedAt?: string;
  initiatorPortfolioItemId?: string;
  recipientPortfolioItemId?: string;
  initiatorWeeklyStoryConsent?: boolean;
  recipientWeeklyStoryConsent?: boolean;
  weeklyStorySharedAt?: string;
  cancelledByUserId?: string;
  cancelReason?: string;
  disputedByUserId?: string;
  disputeReason?: string;
  disputedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 5. CHALLENGE RELAY (Public user-launched challenges + Fork/Remix & Pass)
// ---------------------------------------------------------------------------
export type RelayChallengeCategory =
  | 'creative'
  | 'skill'
  | 'educational'
  | 'scientific'
  | 'quick'
  | 'fun'
  | 'project'
  | 'group';

export interface RelaySubmission {
  id: string;
  userId: string;
  userName: string;
  summary: string;
  evidenceUrl?: string;
  promotedToProofId?: string;
  reviewStatus?: 'pending' | 'verified' | 'revision_requested' | 'rejected';
  reviewerNote?: string;
  reviewedByUserId?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface RelayChallenge {
  id: string;
  creatorId: string;
  scope: ResourceScope; // 'public' | 'community'
  communityId?: string;
  title: string;
  description: string;
  rules: string;
  category: RelayChallengeCategory;
  difficulty: 'easy' | 'medium' | 'hard';
  skillTags: string[];
  requiredSkills?: string[];
  durationDays?: number;
  submissionMethod?: 'link' | 'text' | 'file' | 'mixed';
  submissionGuide: string;
  participantIds: string[];
  submissions: RelaySubmission[];
  // Fork / Remix & Pass lineage
  parentChallengeId?: string;
  rootChallengeId?: string;
  originalAuthorId?: string;
  contributorIds?: string[];
  isRemix?: boolean;
  sourceProjectId?: string;
  forkCount: number;
  invitePassCount: number;
  viewCount: number;
  status: 'active' | 'closed' | 'archived';
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 6. FEEDBACK LINK (Structured work reviews & clarifications)
// ---------------------------------------------------------------------------
export interface FeedbackResponseItem {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  rating?: 1 | 2 | 3 | 4 | 5;
  isBest?: boolean;
  clarificationRequest?: string;
  clarificationReply?: string;
  createdAt: string;
}

export interface FeedbackRequest {
  id: string;
  ownerId: string;
  scope: ResourceScope; // 'personal' (private) | 'public' | 'community'
  visibility?: 'private' | 'unlisted' | 'public';
  communityId?: string;
  title: string;
  workUrl?: string;
  contextSummary: string;
  question: string;
  responseGuidelines?: string;
  linkedProjectId?: string;
  linkedRoomId?: string;
  linkedProofId?: string;
  status: 'open' | 'closed';
  responses: FeedbackResponseItem[];
  viewCount: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 7. IDEA GARDEN (Contribution Lineage + Fork/Remix + Convert to Project)
// ---------------------------------------------------------------------------
export type IdeaEntryKind = 'idea' | 'question' | 'solution';

export interface IdeaContributionLine {
  id: string;
  authorId: string;
  authorName: string;
  kind: 'refinement' | 'solution' | 'question' | 'collab_offer' | 'fork';
  body: string;
  createdAt: string;
}

export interface IdeaEntry {
  id: string;
  authorId: string;
  scope: ResourceScope; // 'personal' (private) | 'public' | 'community'
  visibility?: 'private' | 'unlisted' | 'public';
  status?: 'open' | 'seeking_collaborator' | 'converted' | 'closed' | 'archived';
  communityId?: string;
  kind: IdeaEntryKind;
  title: string;
  body: string;
  interests: string[];
  seekingCollaborators: boolean;
  lineage: IdeaContributionLine[];
  parentIdeaId?: string;
  rootIdeaId?: string;
  originalAuthorId?: string;
  forkCount: number;
  convertedToProjectId?: string;
  sourceRoomId?: string;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 8. FOCUS SPRINTS (Solo or public 10 / 25 / 45 min sessions — zero tracking)
// ---------------------------------------------------------------------------
export type FocusDuration = 10 | 25 | 45;

export interface FocusSprint {
  id: string;
  hostUserId: string;
  hostName: string;
  scope: 'personal' | 'public';
  title: string;
  taskNote: string;
  durationMinutes: FocusDuration;
  participantIds: string[];
  status: 'active' | 'paused' | 'completed' | 'cancelled' | 'expired';
  startedAt: string;
  endsAt: string;
  pausedAt?: string;
  remainingSecondsOnPause?: number;
  projectId?: string;
  goalId?: string;
  outcomesByUser: Record<string, { summary: string; completedAt: string }>;
}

// ---------------------------------------------------------------------------
// 9. MEMBER-TO-OWNER INTEGRATION PROPOSAL (Non-spam, Owner must verify)
// ---------------------------------------------------------------------------
export interface OwnerIntegrationProposal {
  id: string;
  proposerUserId: string;
  proposerName: string;
  groupName: string;
  platform: 'telegram' | 'discord';
  note?: string;
  proposalCode: string;
  status: 'shared' | 'viewed' | 'accepted';
  createdAt: string;
}

// ---------------------------------------------------------------------------
// 10. ORGANIC GROWTH & NEXT MOVE VIEW MODELS
// ---------------------------------------------------------------------------
export interface NextMoveItem {
  id: string;
  kind: 'project_step' | 'goal_step' | 'challenge' | 'help_request' | 'exchange_match' | 'feedback' | 'idea' | 'focus_sprint' | 'skill_proof';
  title: string;
  subtitle: string;
  reason: string; // Explicit "Why this appeared"
  estimatedMinutes: 5 | 15 | 30;
  href?: string;
  actionTab?: string;
  targetId?: string;
}

export interface GrowthFunnelEvent {
  id: string;
  userId?: string;
  event:
    | 'first_meaningful_action'
    | 'room_created'
    | 'room_visit'
    | 'room_response'
    | 'project_created'
    | 'project_progressed'
    | 'project_forked'
    | 'challenge_created'
    | 'challenge_forked'
    | 'challenge_passed'
    | 'challenge_submitted'
    | 'proof_submitted'
    | 'feedback_created'
    | 'feedback_replied'
    | 'exchange_listed'
    | 'exchange_completed'
    | 'idea_created'
    | 'idea_forked'
    | 'focus_completed'
    | 'share_clicked'
    | 'referral_signup';
  entityType?: string;
  entityId?: string;
  referrerUserId?: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// 11. PERSONAL FREE LIMITS, USAGE LEDGER, CREDITS & REFERRAL BOOST ENGINE
// Strict 4-scope separation: Personal Space | Public Platform | Community Workspace | Credits & Rewards
// ---------------------------------------------------------------------------
export type CreditPricingTier = 'light' | 'medium' | 'heavy';

export type PaidPersonalOperationKey =
  | 'project_deep_analytics'
  | 'skill_proof_readiness_audit'
  | 'weekly_story_full_export';

export type PersonalUsageMetricKey =
  | 'active_open_projects'
  | 'new_open_rooms_monthly'
  | 'active_open_rooms'
  | 'room_valid_responses'
  | 'challenges_created_monthly'
  | 'challenge_participations_monthly'
  | 'active_exchange_offers'
  | 'active_exchange_needs'
  | 'new_exchange_proposals_monthly'
  | 'skill_proof_submissions_monthly'
  | 'weekly_story_weekly'
  | 'personal_storage_bytes';

export interface PersonalLimitsConfig {
  id: 'default';
  activeOpenProjects: number;
  newOpenRoomsPerMonth: number;
  activeOpenRooms: number;
  maxResponsesPerRoom: number;
  challengesCreatedPerMonth: number;
  challengeParticipationsPerMonth: number;
  activeExchangeOffers: number;
  activeExchangeNeeds: number;
  newExchangeProposalsPerMonth: number;
  skillProofSubmissionsPerMonth: number;
  weeklyStoryPerWeek: number;
  personalStorageBytes: number;
  maxFileSizeBytes: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface CreditPricingConfig {
  id: 'default';
  tiers: Record<CreditPricingTier, number>;
  operations: Record<PaidPersonalOperationKey, CreditPricingTier>;
  boostDailySpendLimit: number;
  referralRewardCredits: number;
  referralRewardBoostDays: number;
  referralCooldownDays: number;
  qualifiedReferralsRequired: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface PersonalUsageLedgerEntry {
  id: string;
  userId: string;
  metric: PersonalUsageMetricKey;
  periodKey: string; // 'YYYY-MM', 'YYYY-Www', or 'lifetime' / roomId for room_valid_responses
  entityId?: string;
  idempotencyKey: string;
  bytes?: number;
  createdAt: string;
}

export type WalletScope = 'personal' | 'workspace';
export type CreditCategory = 'purchased' | 'trial' | 'promotional' | 'referral';

export type WorkspaceCreditOperationKey =
  | 'scheduled_announcement'
  | 'advanced_matching'
  | 'contribution_verification_batch'
  | 'advanced_analytics_report'
  | 'extra_automation_run'
  | 'advanced_report_export';

export interface CreditPackOffer {
  id: 'pack_250' | 'pack_600' | 'pack_1400';
  credits: number;
  proposedPriceUsd: number;
  billingType: 'one_time';
  checkoutStatus: 'requires_whop_checkout_setup';
  allowedWalletScopes: WalletScope[];
}

export interface CreditTransaction {
  id: string;
  userId: string;
  walletScope?: WalletScope; // Defaults to 'personal' for legacy rows
  workspaceId?: string; // Required when walletScope === 'workspace'
  creditCategory?: CreditCategory;
  amount: number; // positive integer for grant/refund/expire(released), negative for reserve/commit delta tracking
  type: 'grant' | 'reserve' | 'commit' | 'refund' | 'expire';
  status: 'granted' | 'reserved' | 'committed' | 'refunded' | 'expired';
  source: string;
  relatedAction?: string;
  idempotencyKey: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
  meta?: Record<string, any>;
}

export interface PersonalBoostRecord {
  id: string;
  userId: string;
  source: 'referral_reward' | 'admin';
  startedAt: string;
  expiresAt: string;
  creditsGranted: number;
  dailyCreditLimit: number;
  status: 'active' | 'expired';
  rewardCycleId?: string;
}

export interface QualifiedReferralRecord {
  id: string;
  referrerUserId: string;
  referredUserId: string; // Immutable 1:1 attribution
  walletScope?: WalletScope; // Defaults to 'personal'
  workspaceId?: string; // Bound target workspace when walletScope === 'workspace'
  workspaceMembershipVerified?: boolean;
  roomId?: string;
  emailNormalized?: string;
  identityVerified: boolean;
  onboardingCompleted: boolean;
  meaningfulActionCompleted: boolean;
  meaningfulActionType?: string;
  deviceSignalHash?: string;
  duplicateFlag: boolean;
  selfReferralFlag: boolean;
  status: 'pending' | 'qualified' | 'disqualified';
  disqualificationReason?: string;
  rewardCycleId?: string;
  createdAt: string;
  qualifiedAt?: string;
  updatedAt: string;
}

export interface WorkspaceProTrialRecord {
  id: string;
  workspaceId: string;
  activatedByUserId: string;
  costCredits: number;
  startedAt: string;
  expiresAt: string;
  scheduledPostsLimit: number;
  scheduledPostsUsed: number;
  advancedReportsLimit: number;
  advancedReportsUsed: number;
  automationRunsLimit: number;
  automationRunsUsed: number;
  status: 'active' | 'expired';
}

export interface ShareLinkSlotAddon {
  id: string;
  userId: string;
  extraSlots: number;
  costCredits: number;
  startedAt: string;
  expiresAt: string;
  idempotencyKey: string;
}

export interface PromoPostSubmission {
  id: string;
  workspaceId: string;
  submittedByUserId: string;
  platform: 'x' | 'telegram' | 'discord' | 'linkedin' | 'youtube' | 'other';
  postUrl: string;
  campaignCode: string;
  status: 'pending_verification' | 'verified' | 'rejected';
  rewardCredits: number;
  creditTransactionId?: string;
  reviewedByUserId?: string;
  reviewNote?: string;
  submittedAt: string;
  reviewedAt?: string;
}

export interface PersonalStorageFileMeta {
  id: string;
  userId: string;
  projectId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind?: 'external_link' | 'uploaded_file';
  storageBackend?: 'external' | 'supabase_storage';
  url?: string;
  createdAt: string;
}

export interface QuotaMetricSummary {
  used: number;
  limit: number;
  remaining: number;
  period: 'active' | 'monthly' | 'weekly' | 'bytes';
  resetAt: string | null;
}

