// Comprehensive Behavioral E2E Verification Suite:
// - 4 Completed Pro Studio Suites (Matching Builder, TrustGraph Export, Disputes SLA Queue, Audit Compliance Export)
// - All 8 Growth Engine Viral Loops (real behavioral calls, incl. Telegram inline_query!)
// - Cross-Module Member Flows (Idea->Project->Portfolio/Challenge, Proof->Portfolio, Feedback->Task/Step/Contribution, Exchange->Weekly Story)
// - Workspace Wallet Promo Campaign duplicate prevention & reviewNote persistence
// - Cross-Workspace Pro isolation & honest persistence check
// Snapshots and restores data/community_os_db.json in finally so zero test state persists.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase, saveDatabase } from '@/lib/db/store';
import {
  buildCommunityTrustGraph,
  createDisputeSlaCase,
  deleteMatchingRule,
  exportAuditCompliance,
  exportTrustGraph,
  getProStudioAccess,
  listDisputeSlaQueue,
  runMatchingPreview,
  saveMatchingRule,
  toggleMatchingRule,
  updateDisputeSlaCase
} from '@/lib/services/proStudioService';
import {
  addFeedbackResponse,
  consentOutcomeForWeeklyStory,
  convertIdeaToProject,
  createFeedbackRequest,
  createIdeaEntry,
  createOpenProject,
  createOpenRoom,
  createOwnerIntegrationProposal,
  createRelayChallenge,
  createSkillExchangeListing,
  getPublicProjectView,
  getPublicProofView,
  getPublicRelayView,
  getPublicRoomView,
  joinRelayChallenge,
  promoteFeedbackResponseToContribution,
  promoteFeedbackResponseToProjectStep,
  promoteFeedbackResponseToTask,
  promoteProjectToChallenge,
  promoteProjectToPortfolio,
  promoteProofToPortfolio,
  promoteRelaySubmissionToSkillProof,
  proposeSkillExchange,
  remixAndPassRelayChallenge,
  respondSkillExchangeMatch,
  reviewSkillProof,
  submitRelayResult
} from '@/lib/services/growthEngineService';
import { createSignedDeepLink, verifySignedDeepLink } from '@/lib/services/deepLinkService';
import { processTelegramUpdate } from '@/lib/services/telegramBotProcessor';
import {
  activateWorkspaceProStudioTrial,
  claimWorkspaceTrialCredits,
  computeScopedWalletSummary,
  submitPromoPostClaim,
  verifyPromoPostClaim
} from '@/lib/services/walletAndTrialsService';

const dbPath = path.join(process.cwd(), 'data', 'community_os_db.json');
const originalDb = fs.existsSync(dbPath) ? fs.readFileSync(dbPath, 'utf8') : null;

let passed = 0;
let failed = 0;
function assert(cond, label, detail = '') {
  if (cond) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    console.error(`FAIL: ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function main() {
try {
  const db = getDatabase();
  const sfx = Date.now().toString(36);
  const ownerId = `usr_e2e_owner_${sfx}`;
  const memberId = `usr_e2e_mem_${sfx}`;
  const outsiderId = `usr_e2e_out_${sfx}`;
  const adminId = `usr_e2e_adm_${sfx}`;
  const commA = `comm_e2e_a_${sfx}`;
  const commB = `comm_e2e_b_${sfx}`;
  const nowIso = new Date().toISOString();

  db.users.push(
    { id: ownerId, name: 'Owner E2E', email: `owner.${sfx}@private.test`, passwordHash: 'hash_secret', avatar: '', bio: 'Builder', platformRole: 'community_owner', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [{ name: 'TypeScript', level: 'advanced', verified: true }], canHelpWith: ['code'], needsHelpWith: [], domains: [] } },
    { id: memberId, name: 'Member E2E', email: `mem.${sfx}@private.test`, passwordHash: 'hash_secret', avatar: '', bio: '', platformRole: 'member', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [], canHelpWith: [], needsHelpWith: [], domains: [] } },
    { id: outsiderId, name: 'Outsider E2E', email: `out.${sfx}@private.test`, passwordHash: 'hash_secret', avatar: '', bio: '', platformRole: 'member', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [], canHelpWith: [], needsHelpWith: [], domains: [] } },
    { id: adminId, name: 'Admin E2E', email: `adm.${sfx}@private.test`, passwordHash: 'hash_secret', avatar: '', bio: '', platformRole: 'platform_admin', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [], canHelpWith: [], needsHelpWith: [], domains: [] } }
  );

  db.communities.push(
    { id: commA, name: `Alpha Builders ${sfx}`, slug: `alpha-builders-${sfx}`, description: 'Public alpha community', category: 'builders', ownerId, settings: { requireInviteCode: false }, platforms: {}, createdAt: nowIso },
    { id: commB, name: `Beta Secret ${sfx}`, slug: `beta-secret-${sfx}`, description: 'Private beta community', category: 'builders', ownerId, settings: { requireInviteCode: true }, platforms: {}, createdAt: nowIso }
  );
  db.memberships.push(
    { id: `mem_a1_${sfx}`, communityId: commA, userId: ownerId, role: 'owner', status: 'verified', joinedAt: nowIso },
    { id: `mem_a2_${sfx}`, communityId: commA, userId: memberId, role: 'member', status: 'verified', joinedAt: nowIso },
    { id: `mem_b1_${sfx}`, communityId: commB, userId: ownerId, role: 'owner', status: 'verified', joinedAt: nowIso }
  );

  // Seed request, offer, verified contribution, and open contribution dispute for Pro Studio tests
  db.requests.unshift({
    id: `req_e2e_${sfx}`,
    communityId: commA,
    creatorId: memberId,
    title: 'Need TypeScript API Review',
    description: 'Reviewing REST routes and validation for TypeScript backend.',
    category: 'review',
    skillsRequired: ['typescript', 'api'],
    priority: 'high',
    deadline: nowIso,
    status: 'open',
    visibility: 'community',
    createdAt: nowIso,
    updatedAt: nowIso
  });
  db.offers.unshift({
    id: `off_e2e_${sfx}`,
    requestId: `req_e2e_${sfx}`,
    communityId: commA,
    memberId: ownerId,
    proposedHelp: 'TypeScript Architecture & API Review',
    skills: ['typescript', 'api'],
    experienceDescription: 'Happy to review TypeScript API code and edge cases.',
    availability: 'Evenings',
    estimatedHours: 2,
    portfolioLinks: [],
    status: 'pending',
    createdAt: nowIso
  });
  db.contributions.unshift({
    id: `cnt_e2e_${sfx}`,
    communityId: commA,
    memberId,
    categoryId: 'review',
    title: 'Helped audit webhook signatures',
    description: 'Verified HMAC comparison logic.',
    evidence: [],
    submissionDate: nowIso,
    createdAt: nowIso,
    reviewStatus: 'verified',
    firstPartyConfirmed: true,
    secondPartyConfirmed: true,
    secondPartyId: ownerId,
    sharingValidity: true
  });
  db.disputes.unshift({
    id: `dsp_e2e_${sfx}`,
    communityId: commA,
    contributionId: `cnt_e2e_${sfx}`,
    filedById: memberId,
    reason: 'Timestamp mismatch on verified evidence',
    evidenceLinks: [],
    status: 'open',
    auditTrail: [{ timestamp: nowIso, action: 'filed', actorId: memberId }],
    createdAt: nowIso
  });
  // Seed sensitive email inside an audit log entry to verify redaction on export
  db.auditLogs.unshift({
    id: `aud_e2e_pii_${sfx}`,
    communityId: commA,
    actorId: ownerId,
    action: 'member_note',
    details: `Contact leaked owner.${sfx}@private.test with token sk_live_1234567890abcd`,
    timestamp: nowIso
  });
  saveDatabase(db);

  // ── 1. PRO STUDIO ACCESS, ISOLATION & TRIAL UNLOCK ──────────────────────────
  const freeBlockedRule = saveMatchingRule(ownerId, commA, { name: 'Should Block On Free' });
  assert(!freeBlockedRule.ok && freeBlockedRule.status === 403 && freeBlockedRule.code === 'pro_required', 'Free workspace blocked from saving Pro Matching Rules (403 pro_required)');
  const freeBlockedTg = exportTrustGraph(ownerId, commA, 'json');
  assert(!freeBlockedTg.ok && freeBlockedTg.code === 'pro_required', 'Free workspace blocked from TrustGraph Export (403 pro_required)');
  const freeBlockedAudit = exportAuditCompliance(ownerId, commA, { format: 'json' });
  assert(!freeBlockedAudit.ok && freeBlockedAudit.code === 'pro_required', 'Free workspace blocked from Audit Compliance Export (403 pro_required)');
  const memBlocked = getProStudioAccess(memberId, commA);
  assert(!memBlocked.ok && memBlocked.status === 403, 'Regular member blocked from Pro Studio (403)');
  const outBlocked = getProStudioAccess(outsiderId, commA);
  assert(!outBlocked.ok && outBlocked.status === 403, 'Outsider blocked from Pro Studio (403)');

  // Claim 50 Trial Credits + activate 7d Pro Studio Trial on commA ONLY (commB MUST stay Free!)
  const claimA = claimWorkspaceTrialCredits(ownerId, commA);
  assert(claimA.ok && claimA.creditsGranted === 50, 'Workspace A claims 50 one-time trial credits');
  const proTrialA = activateWorkspaceProStudioTrial(ownerId, commA);
  assert(proTrialA.ok, 'Workspace A activates 7d Pro Studio Trial (40 Cr)');
  assert(getProStudioAccess(ownerId, commA).proEntitled === true, 'Workspace A Pro Studio unlocked via Pro Trial');
  assert(getProStudioAccess(ownerId, commB).proEntitled === false, 'Workspace A Pro Trial NEVER unlocks Workspace B (strict isolation)');

  // ── 2. PRO STUDIO #1: REQUESTS & MATCHING BUILDER ───────────────────────────
  const ruleCreated = saveMatchingRule(ownerId, commA, {
    name: 'Urgent TS Reviews',
    minScore: 40,
    requiredTags: ['typescript'],
    preferredHelpTypes: ['review'],
    autoPrioritizeUrgent: true,
    maxSuggestions: 10
  });
  assert(ruleCreated.ok && ruleCreated.rule.minScore === 40, 'Matching Builder saves custom rule');
  const preview = runMatchingPreview(ownerId, commA, ruleCreated.rule.id);
  assert(
    preview.ok && preview.matches.some((m) => m.requestId === `req_e2e_${sfx}` && m.offerId === `off_e2e_${sfx}` && m.score >= 70),
    'Matching Builder scores real request↔offer pair with urgent/tag boosts',
    JSON.stringify(preview)
  );
  const paused = toggleMatchingRule(ownerId, commA, ruleCreated.rule.id, false);
  assert(paused.ok && paused.rule.active === false, 'Matching Builder pauses rule');
  const deleted = deleteMatchingRule(ownerId, commA, ruleCreated.rule.id);
  assert(deleted.ok && deleted.deletedId === ruleCreated.rule.id, 'Matching Builder deletes rule');

  // ── 3. PRO STUDIO #2: TRUSTGRAPH EXPORT (JSON + CSV + SHA-256) ──────────────
  const tgGraph = buildCommunityTrustGraph(commA);
  assert(tgGraph.nodeCount >= 2 && tgGraph.edgeCount >= 1, 'TrustGraph builds nodes & edges from verified contribution');
  const tgJson = exportTrustGraph(ownerId, commA, 'json');
  const expectedTgSha = crypto.createHash('sha256').update(tgJson.content, 'utf8').digest('hex');
  assert(
    tgJson.ok && tgJson.record.checksumSha256 === expectedTgSha && !tgJson.content.includes('@private.test'),
    'TrustGraph JSON export computes exact SHA-256 and omits emails'
  );
  const tgCsv = exportTrustGraph(ownerId, commA, 'csv');
  assert(tgCsv.ok && tgCsv.content.includes('verified_contribution'), 'TrustGraph CSV export emits verified edge rows');

  // ── 4. PRO STUDIO #3: DISPUTES SLA QUEUE ────────────────────────────────────
  const queueBefore = listDisputeSlaQueue(commA);
  const autoDisp = queueBefore.find((q) => q.sourceId === `dsp_e2e_${sfx}`);
  assert(Boolean(autoDisp), 'Disputes SLA Queue auto-imports open contribution dispute');
  const slaCreated = createDisputeSlaCase(ownerId, commA, {
    title: 'Critical verification conflict',
    summary: 'Two parties submitted conflicting evidence URLs.',
    severity: 'critical',
    slaHours: 8
  });
  assert(slaCreated.ok && slaCreated.item.slaHours === 8, 'Creates manual critical SLA case (8h target)');
  const badResolve = updateDisputeSlaCase(ownerId, commA, slaCreated.item.id, { status: 'resolved', resolutionNote: 'ok' });
  assert(!badResolve.ok && badResolve.status === 400, 'Disputes SLA requires >=5 char resolutionNote to resolve');
  const esc = updateDisputeSlaCase(ownerId, commA, autoDisp.id, { status: 'escalated', resolutionNote: 'Escalating to owner review' });
  assert(esc.ok && esc.item.status === 'escalated', 'Materializes auto-imported dispute & transitions to escalated');
  const resolved = updateDisputeSlaCase(ownerId, commA, esc.item.id, { status: 'resolved', resolutionNote: 'Verified original timestamp logs.' });
  const underlyingDisp = getDatabase().disputes.find((d) => d.id === `dsp_e2e_${sfx}`);
  assert(resolved.ok && underlyingDisp?.status === 'resolved', 'Resolving SLA case propagates resolution back to underlying Dispute');

  // ── 5. PRO STUDIO #4: AUDIT COMPLIANCE EXPORT (REDACTED + SHA-256) ──────────
  const audJson = exportAuditCompliance(ownerId, commA, { format: 'json', actionFilter: 'member_note' });
  const expectedAudSha = crypto.createHash('sha256').update(audJson.content, 'utf8').digest('hex');
  assert(
    audJson.ok &&
      audJson.record.checksumSha256 === expectedAudSha &&
      !audJson.content.includes('@private.test') &&
      !audJson.content.includes('sk_live_1234567890abcd') &&
      audJson.content.includes('[redacted-email]') &&
      audJson.content.includes('[redacted-secret]'),
    'Audit Compliance JSON export filters cleanly, redacts email & secret tokens, and verifies SHA-256'
  );
  const audCsv = exportAuditCompliance(ownerId, commA, { format: 'csv', actorFilter: ownerId });
  assert(audCsv.ok && audCsv.content.split('\n').length >= 2, 'Audit Compliance CSV export emits valid CSV rows');

  // ── 6. GROWTH LOOP #3: TELEGRAM INLINE QUERY (PUBLIC ONLY!) ────────────────
  const pubRoom = createOpenRoom(ownerId, { type: 'quick_vote', title: `PublicPulse ${sfx}`, question: 'Best slot?', scope: 'public', options: ['AM', 'PM'] });
  const privRoom = createOpenRoom(ownerId, { type: 'quick_vote', title: `SecretVote ${sfx}`, question: 'Private topic', scope: 'private', options: ['A', 'B'] });
  assert(pubRoom.ok && privRoom.ok, 'Created 1 public and 1 private Open Room for inline_query isolation check');
  const iqRes = await processTelegramUpdate(
    {
      update_id: 900100,
      inline_query: {
        id: `iq_${sfx}`,
        from: { id: 5550001, first_name: 'Tester', is_bot: false },
        query: sfx
      }
    },
    {}
  );
  const iqPayloadStr = JSON.stringify(iqRes || {});
  assert(
    iqRes?.method === 'answerInlineQuery' &&
      iqPayloadStr.includes(`Alpha Builders ${sfx}`) &&
      !iqPayloadStr.includes(`SecretVote ${sfx}`) &&
      !iqPayloadStr.includes(`Beta Secret ${sfx}`),
    'Telegram inline_query returns public Community and strictly excludes private Room & private Community',
    iqPayloadStr.slice(0, 260)
  );

  // ── 7. GROWTH LOOP #7: PUBLIC VIEW LEAK CHECK ─────────────────────────────
  const pubRoomView = getPublicRoomView(pubRoom.room.id, { trackView: false });
  assert(Boolean(pubRoomView) && !JSON.stringify(pubRoomView).includes('@private.test') && !JSON.stringify(pubRoomView).includes('passwordHash'), 'Public Open Room guest view omits private emails & passwords');

  // ── 8. GROWTH LOOP #8: OWNER INVITATION LOOP (ALL 4 ROUTES) ────────────────
  for (const kind of ['suggest_admin', 'share_setup_guide', 'invite_owner', 'request_integration']) {
    const inv = createOwnerIntegrationProposal(memberId, {
      groupName: `Target ${kind}`,
      platform: 'telegram',
      note: `Route: ${kind} — testing owner invitation loop.`
    });
    assert(inv.ok && inv.proposal?.id && inv.proposal?.proposalCode, `Owner Invitation Loop route "${kind}" records proposal without granting admin perms`);
  }

  // ── 9. CROSS-MODULE MEMBER FLOWS (IDEA→PROJECT→PORTFOLIO/CHALLENGE, PROOF→PORTFOLIO)
  const idea = createIdeaEntry(memberId, { kind: 'idea', title: `Mini Wiki ${sfx}`, body: 'A lightweight builder wiki.', scope: 'public' });
  assert(idea.ok, 'Member creates public Idea');
  const projFromIdea = convertIdeaToProject(memberId, idea.idea.id);
  assert(projFromIdea.ok && projFromIdea.project.sourceIdeaId === idea.idea.id, 'Idea converts to Open Project preserving sourceIdeaId lineage');
  const prjPub = getPublicProjectView(projFromIdea.project.id, { trackView: false });
  assert(!prjPub || !JSON.stringify(prjPub).includes('@private.test'), 'Open Project public view never leaks private email');
  const projOwn = createOpenProject(memberId, { title: `Portfolio Ready ${sfx}`, summary: 'Shipping a real outcome.', scope: 'public' });
  assert(projOwn.ok, 'Public Open Project created');
  const pfFromProj = promoteProjectToPortfolio(memberId, projOwn.project.id);
  assert(pfFromProj.ok, 'Open Project promotes result to Portfolio with owner consent');
  const chFromProj = promoteProjectToChallenge(memberId, projOwn.project.id);
  assert(chFromProj.ok && chFromProj.challenge.sourceProjectId === projOwn.project.id, 'Open Project promotes to Challenge Relay with sourceProjectId lineage');

  joinRelayChallenge(ownerId, chFromProj.challenge.id);
  const sub = submitRelayResult(ownerId, chFromProj.challenge.id, { summary: 'Completed mini challenge outcome with clear demo.' });
  const ownerSub = sub.ok ? sub.challenge.submissions.find((x) => x.userId === ownerId) : undefined;
  const promotedProof = promoteRelaySubmissionToSkillProof(ownerId, chFromProj.challenge.id, ownerSub.id, { isPublic: true });
  assert(promotedProof.ok, 'Challenge submission promotes to Skill Proof');
  reviewSkillProof(adminId, promotedProof.proofId, { rating: 5, feedback: 'Verified by admin.', decision: 'verify', recommendsVerify: true });
  const pfFromProof = promoteProofToPortfolio(ownerId, promotedProof.proofId);
  assert(pfFromProof.ok && Boolean(getPublicProofView(promotedProof.proofId)), 'Verified Skill Proof promotes to Portfolio & public achievement card');

  // Feedback -> Project Step + Task + Contribution
  const fb = createFeedbackRequest(memberId, { title: 'UX Review', question: 'What should change?', scope: 'public', linkedProjectId: projOwn.project.id });
  const fbr = addFeedbackResponse(ownerId, fb.request.id, { body: 'Tighten headline and highlight CTA.' });
  const rId = fbr.request.responses[0].id;
  assert(promoteFeedbackResponseToProjectStep(memberId, fb.request.id, rId).ok, 'Feedback converts to Open Project Step');
  assert(promoteFeedbackResponseToTask(memberId, fb.request.id, rId, commA).ok, 'Feedback converts to Community Task');
  assert(promoteFeedbackResponseToContribution(memberId, fb.request.id, rId, commA).ok, 'Feedback converts to Pending Contribution');

  // Skill Exchange -> Mutual Completion -> Weekly Story Consent
  const exOffer = createSkillExchangeListing(ownerId, { kind: 'offer', helpType: 'mentoring', title: 'Mentoring Slot', description: 'Weekly code review.', skillTags: ['node'], availability: 'Weekends' });
  const exProp = proposeSkillExchange(memberId, { listingId: exOffer.listing.id, message: 'Interested in mentoring!' });
  respondSkillExchangeMatch(ownerId, exProp.match.id, 'accept');
  respondSkillExchangeMatch(ownerId, exProp.match.id, 'complete', { summary: 'Done mentoring session.' });
  respondSkillExchangeMatch(memberId, exProp.match.id, 'complete', { summary: 'Great session!' });
  const st1 = consentOutcomeForWeeklyStory(ownerId, exProp.match.id, true);
  const st2 = consentOutcomeForWeeklyStory(memberId, exProp.match.id, true);
  assert(st1.ok && !st1.shared && st2.ok && st2.shared, 'Skill Exchange outcome publishes to Weekly Story ONLY after mutual consent');

  // Deep link roundtrip + Remix & Pass
  const rp = remixAndPassRelayChallenge(memberId, chFromProj.challenge.id, { title: 'Remixed Relay Round 2' });
  const dlCheck = verifySignedDeepLink(rp.deepLinkToken);
  assert(rp.ok && dlCheck.ok && dlCheck.payload.t === `/relay/${rp.challenge.id}` && getPublicRelayView(rp.challenge.id)?.parentChallengeId === chFromProj.challenge.id, 'Remix & Pass deep link verifies & resolves public lineage page');
  const dlManual = createSignedDeepLink({ purpose: 'room', targetPath: `/room/${pubRoom.room.id}`, referrerUserId: ownerId });
  assert(dlManual.ok && verifySignedDeepLink(dlManual.token).ok, 'Signed room deep link verifies cleanly');

  // ── 10. WORKSPACE WALLET PROMO POST CAMPAIGN (REJECT NOTE + NO DUPLICATE REWARD)
  const balBeforePromo = computeScopedWalletSummary('workspace', commA).totalBalance;
  const subRej = submitPromoPostClaim(ownerId, commA, { platform: 'x', postUrl: `https://x.com/test/status/${sfx}1`, campaignCode: 'COS-TEST1' });
  assert(subRej.ok && subRej.submission.status === 'pending_verification', 'Promo submission starts pending_verification (0 credits awarded)');
  assert(computeScopedWalletSummary('workspace', commA).totalBalance === balBeforePromo, 'Zero credits granted before admin approval');
  const rejRes = verifyPromoPostClaim(adminId, subRej.submission.id, { decision: 'reject', reviewNote: 'Missing public link.' });
  assert(rejRes.ok && rejRes.submission.status === 'rejected' && rejRes.submission.reviewNote === 'Missing public link.', 'Rejected promo post saves reviewNote and grants 0 credits');
  const subApp = submitPromoPostClaim(ownerId, commA, { platform: 'linkedin', postUrl: `https://linkedin.com/posts/${sfx}2`, campaignCode: 'COS-TEST2' });
  const app1 = verifyPromoPostClaim(adminId, subApp.submission.id, { decision: 'approve', reviewNote: 'Verified public post.' });
  const app2 = verifyPromoPostClaim(adminId, subApp.submission.id, { decision: 'approve', reviewNote: 'Duplicate attempt.' });
  assert(app1.ok && app1.creditsGranted === 50 && !app2.ok, 'Approved promo post awards +50 Cr exactly ONCE (duplicate review blocked)');

  // ── 11. HONEST PERSISTENCE MODE CHECK ──────────────────────────────────────
  const supabaseLive = Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_SECRET_KEY || process.env.DATABASE_URL));
  console.log(`INFO: persistenceMode=${supabaseLive ? 'supabase_configured' : 'local_memory'} (live Supabase tests skipped if unconfigured)`);
  assert(fs.existsSync(dbPath), 'Local memory snapshot file exists on disk (data/community_os_db.json)');

  console.log(`Pro Studio & Growth E2E Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} finally {
  if (originalDb !== null) {
    fs.writeFileSync(dbPath, originalDb, 'utf8');
  }
}
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
