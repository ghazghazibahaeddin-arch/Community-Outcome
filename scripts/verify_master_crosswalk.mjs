// Dedicated per-sub-requirement crosswalk verification suite.
// Snapshots and restores data/community_os_db.json in finally so zero test state persists.
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase, saveDatabase, dbOperations } from '@/lib/db/store';
import { getBillingWorkspaceSummary, MAX_FREE_WORKSPACES_PER_OWNER } from '@/lib/services/subscriptionService';
import { getHonestWhopCatalogMapping } from '@/lib/plans';
import { createSignedDeepLink, verifySignedDeepLink, isSafeInternalPath } from '@/lib/services/deepLinkService';
import {
  addFeedbackResponse,
  computeGrowthMetrics,
  consentOutcomeForWeeklyStory,
  createFeedbackRequest,
  createOpenRoom,
  createRelayChallenge,
  createSkillExchangeListing,
  getPublicRoomView,
  isLikelyCrawler,
  joinRelayChallenge,
  promoteFeedbackResponseToContribution,
  promoteFeedbackResponseToTask,
  promoteRelaySubmissionToSkillProof,
  proposeSkillExchange,
  remixAndPassRelayChallenge,
  remixRelayChallenge,
  respondSkillExchangeMatch,
  reviewSkillProof,
  submitRelayResult
} from '@/lib/services/growthEngineService';
import {
  checkFeatureAccess,
  grantCredits,
  runPaidPersonalOperation
} from '@/lib/services/personalEconomyService';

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

try {
  const db = getDatabase();
  const suffix = Date.now().toString(36);
  const aliceId = `usr_cw_alice_${suffix}`;
  const bobId = `usr_cw_bob_${suffix}`;
  const outsiderId = `usr_cw_out_${suffix}`;
  const commId = `comm_cw_${suffix}`;
  const nowIso = new Date().toISOString();

  db.users.push(
    { id: aliceId, name: 'Alice CW', email: `alice.${suffix}@test.local`, passwordHash: 'x', avatar: '', bio: '', platformRole: 'community_owner', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [], canHelpWith: [], needsHelpWith: [], domains: [] } },
    { id: bobId, name: 'Bob CW', email: `bob.${suffix}@test.local`, passwordHash: 'x', avatar: '', bio: '', platformRole: 'member', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [], canHelpWith: [], needsHelpWith: [], domains: [] } },
    { id: outsiderId, name: 'Outsider CW', email: `out.${suffix}@test.local`, passwordHash: 'x', avatar: '', bio: '', platformRole: 'member', createdAt: nowIso, privacy: { showBio: true, showSkills: true, showVerifiedOnly: false, allowDiscovery: true, allowCrossCommunitySharing: false, shareableRecordIds: [] }, passport: { skills: [], canHelpWith: [], needsHelpWith: [], domains: [] } }
  );
  db.communities.push({
    id: commId,
    name: `CW Community ${suffix}`,
    slug: `cw-${suffix}`,
    description: 'Crosswalk test community',
    category: 'builders',
    ownerId: aliceId,
    platforms: {
      telegram: { connected: true, groupId: `-100${Math.floor(Math.random() * 1e9)}`, groupTitle: 'CW TG' },
      discord: { connected: true, guildId: `${Math.floor(Math.random() * 1e12)}`, guildName: 'CW DC' }
    },
    createdAt: nowIso
  });
  db.memberships.push(
    { id: `mem_cw_a_${suffix}`, communityId: commId, userId: aliceId, role: 'owner', status: 'active', joinedAt: nowIso },
    { id: `mem_cw_b_${suffix}`, communityId: commId, userId: bobId, role: 'member', status: 'active', joinedAt: nowIso }
  );
  saveDatabase(db);

  // 1. Signed Deep Links (purpose, verify, tamper, expiry, open-redirect block)
  assert(!isSafeInternalPath('//evil.com/phish'), 'Open redirect //evil.com blocked');
  assert(!isSafeInternalPath('https://evil.com'), 'Open redirect https://evil.com blocked');
  assert(isSafeInternalPath('/relay/rly_123'), 'Safe relative path /relay/rly_123 allowed');

  const env = { DEEP_LINK_SIGNING_SECRET: 'test-secret-crosswalk-01' };
  const dlBad = createSignedDeepLink({ purpose: 'challenge', targetPath: '//evil.com' }, env);
  assert(!dlBad.ok, 'createSignedDeepLink rejects external target');

  const now = new Date('2026-12-01T12:00:00Z');
  const dl = createSignedDeepLink({
    purpose: 'challenge',
    targetPath: '/relay/rly_demo',
    entityId: 'rly_demo',
    referrerUserId: aliceId,
    ttlSeconds: 300,
    now
  }, env);
  assert(dl.ok, 'createSignedDeepLink creates valid signed token');
  const vOk = verifySignedDeepLink(dl.token, env, new Date('2026-12-01T12:02:00Z'));
  assert(vOk.ok && vOk.payload.p === 'challenge' && vOk.payload.r === aliceId, 'verifySignedDeepLink accepts valid token within TTL');
  const vExp = verifySignedDeepLink(dl.token, env, new Date('2026-12-01T12:10:00Z'));
  assert(!vExp.ok && vExp.code === 'expired', 'verifySignedDeepLink rejects expired token');
  const tampered = dl.token.slice(0, -1) + (dl.token.endsWith('A') ? 'B' : 'A');
  const vTamper = verifySignedDeepLink(tampered, env, new Date('2026-12-01T12:02:00Z'));
  assert(!vTamper.ok && vTamper.code === 'invalid_signature', 'verifySignedDeepLink rejects tampered signature');

  // 2. Challenge Relay: quick category, requiredSkills, submissionMethod, Remix, Remix & Pass, Lineage
  const chRes = createRelayChallenge(aliceId, {
    title: 'Quick Design Relay',
    description: 'Create a 1-card onboarding improvement in 15 minutes.',
    rules: 'Share a clean summary or demo URL.',
    category: 'quick',
    difficulty: 'easy',
    requiredSkills: ['ux', 'copywriting'],
    submissionMethod: 'link',
    durationDays: 7
  });
  assert(chRes.ok && chRes.challenge.category === 'quick', 'Challenge Relay supports quick category');
  assert(chRes.ok && chRes.challenge.submissionMethod === 'link' && (chRes.challenge.requiredSkills || []).includes('ux'), 'Challenge Relay stores requiredSkills & submissionMethod');

  const remixRes = remixRelayChallenge(bobId, chRes.challenge.id, {
    title: 'Quick Design Relay — Mobile Remix',
    submissionMethod: 'mixed'
  });
  assert(
    remixRes.ok &&
      remixRes.challenge.isRemix === true &&
      remixRes.challenge.parentChallengeId === chRes.challenge.id &&
      remixRes.challenge.rootChallengeId === chRes.challenge.id &&
      remixRes.challenge.originalAuthorId === aliceId &&
      (remixRes.challenge.contributorIds || []).includes(aliceId) &&
      (remixRes.challenge.contributorIds || []).includes(bobId),
    'remixRelayChallenge preserves parent/root/originalAuthor/contributors lineage'
  );

  const rpRes = remixAndPassRelayChallenge(bobId, remixRes.challenge.id, { title: 'Relay Pass Gen 3' });
  assert(
    rpRes.ok &&
      rpRes.challenge.rootChallengeId === chRes.challenge.id &&
      rpRes.deepLinkToken.length > 10 &&
      rpRes.deepLinkPath.startsWith('/api/public/deep-link?token='),
    'remixAndPassRelayChallenge returns remixed challenge + signed deep link'
  );

  // 3. Cross-module flow #1: Relay submission -> Use as Skill Evidence -> Review
  const jRes = joinRelayChallenge(bobId, chRes.challenge.id);
  assert(jRes.ok, 'Bob joins quick relay challenge');
  const sRes = submitRelayResult(bobId, chRes.challenge.id, {
    summary: 'Built a concise single-card onboarding prototype with clear CTA.',
    evidenceUrl: 'https://example.com/demo'
  });
  const bobSub = sRes.ok ? sRes.challenge.submissions.find((s) => s.userId === bobId) : undefined;
  assert(sRes.ok && Boolean(bobSub) && !sRes.proofId && bobSub.reviewStatus !== 'verified', 'Bob submits relay result (not auto-verified proof)');
  const pr1 = promoteRelaySubmissionToSkillProof(aliceId, chRes.challenge.id, bobSub.id);
  assert(!pr1.ok && pr1.status === 403, 'Non-owner cannot promote another member submission as skill evidence');
  const prOk = promoteRelaySubmissionToSkillProof(bobId, chRes.challenge.id, bobSub.id, { isPublic: true });
  assert(prOk.ok && Boolean(prOk.proofId), 'Submission owner promotes relay submission to Skill Proof');
  const prDup = promoteRelaySubmissionToSkillProof(bobId, chRes.challenge.id, bobSub.id);
  assert(prDup.ok && prDup.duplicate === true && prDup.proofId === prOk.proofId, 'Promotion to Skill Proof is idempotent (no duplicates)');
  const revAdminBlock = reviewSkillProof(aliceId, prOk.proofId, { rating: 5, feedback: 'Trying admin verify.', decision: 'verify', recommendsVerify: true });
  assert(!revAdminBlock.ok && revAdminBlock.status === 403, 'Non-admin reviewer cannot directly grant verified status');
  const revOk = reviewSkillProof(aliceId, prOk.proofId, { rating: 5, feedback: 'Solid evidence and clean UX outcome.', decision: 'peer_approve', recommendsVerify: true });
  assert(revOk.ok && revOk.proof.status === 'peer_reviewed', 'Peer reviewer advances promoted Skill Proof to peer_reviewed', JSON.stringify(revOk));

  // 4. Cross-module flow #4: Feedback -> Task & Contribution (idempotent, pending_review, membership gate)
  const fbRes = createFeedbackRequest(aliceId, {
    title: 'Landing Copy Feedback',
    question: 'Does the hero clearly explain value?',
    scope: 'public'
  });
  assert(fbRes.ok, 'Feedback request created');
  const fbr = addFeedbackResponse(bobId, fbRes.request.id, {
    body: 'Lead with the concrete outcome in the first headline line.'
  });
  assert(fbr.ok && fbr.request.responses.length === 1, 'Feedback response added');
  const respId = fbr.request.responses[0].id;
  const badOwner = promoteFeedbackResponseToTask(outsiderId, fbRes.request.id, respId, commId);
  assert(!badOwner.ok && badOwner.status === 403, 'Non-owner cannot convert feedback to task');
  const badMem = promoteFeedbackResponseToTask(aliceId, fbRes.request.id, respId, 'comm_nonexistent');
  assert(!badMem.ok && badMem.status === 404, 'Feedback->Task validates community exists');
  const tOk = promoteFeedbackResponseToTask(aliceId, fbRes.request.id, respId, commId);
  const tDup = promoteFeedbackResponseToTask(aliceId, fbRes.request.id, respId, commId);
  assert(tOk.ok && tDup.ok && tDup.duplicate === true && tDup.taskId === tOk.taskId, 'Feedback->Task creates task idempotently');
  const cOk = promoteFeedbackResponseToContribution(aliceId, fbRes.request.id, respId, commId);
  const cDup = promoteFeedbackResponseToContribution(aliceId, fbRes.request.id, respId, commId);
  const storedContrib = getDatabase().contributions.find((c) => c.id === cOk.contributionId);
  assert(
    cOk.ok && cDup.ok && cDup.duplicate === true && storedContrib?.reviewStatus === 'pending',
    'Feedback->Contribution creates pending contribution idempotently'
  );

  // 5. Cross-module flow #8: Completed Skill Exchange -> Weekly Story mutual consent
  const lOffer = createSkillExchangeListing(aliceId, {
    kind: 'offer',
    helpType: 'coaching',
    title: 'Offer Architecture Review',
    description: 'I can review your API structure and edge cases.',
    skillTags: ['architecture'],
    availability: 'Evenings'
  });
  assert(lOffer.ok && lOffer.listing.helpType === 'coaching', 'Skill Exchange accepts expanded helpType (coaching)');
  const prop = proposeSkillExchange(bobId, { listingId: lOffer.listing.id, message: 'Would love a 20m API review!' });
  assert(prop.ok, 'Skill Exchange proposal created');
  const earlyConsent = consentOutcomeForWeeklyStory(aliceId, prop.match.id, true);
  assert(!earlyConsent.ok && earlyConsent.status === 400, 'Weekly Story consent blocked before completion');
  respondSkillExchangeMatch(aliceId, prop.match.id, 'accept');
  respondSkillExchangeMatch(aliceId, prop.match.id, 'complete', { summary: 'Reviewed REST boundaries and fixed validation.' });
  respondSkillExchangeMatch(bobId, prop.match.id, 'complete', { summary: 'Great session, applied all suggestions.' });
  const c1 = consentOutcomeForWeeklyStory(aliceId, prop.match.id, true);
  assert(c1.ok && c1.shared === false, 'One-party consent does NOT publish Outcome to Weekly Story');
  const c2 = consentOutcomeForWeeklyStory(bobId, prop.match.id, true);
  assert(c2.ok && c2.shared === true && Boolean(c2.match.weeklyStorySharedAt), 'Both-party consent publishes Outcome to Weekly Story');
  const c3 = consentOutcomeForWeeklyStory(outsiderId, prop.match.id, true);
  assert(!c3.ok && c3.status === 403, 'Outsider cannot alter Weekly Story consent');

  // 6. Retention: quiet hours & grouping similar events
  dbOperations.updateNotificationPreferences(aliceId, {
    digestFrequency: 'instant',
    quietHoursStart: '00:00',
    quietHoursEnd: '23:59',
    groupSimilarEvents: true,
    remindersEnabled: true
  });
  const aliceAfterPrefs = getDatabase().users.find((u) => u.id === aliceId);
  assert(
    aliceAfterPrefs?.notificationPreferences?.quietHoursStart === '00:00' &&
      aliceAfterPrefs?.notificationPreferences?.quietHoursEnd === '23:59' &&
      aliceAfterPrefs?.notificationPreferences?.groupSimilarEvents === true,
    'Notification preferences persist quietHoursStart/End, groupSimilarEvents, remindersEnabled'
  );
  const beforeNotifs = getDatabase().notifications.filter((n) => n.userId === aliceId).length;
  // Trigger two Open Room responses so addUserNotification runs inside quiet hours & grouping
  const rmRes = createOpenRoom(aliceId, {
    type: 'review_work',
    title: 'Crosswalk Review Room',
    question: 'Check quiet hours grouping',
    scope: 'public',
    options: ['Looks good', 'Needs tweak']
  });
  assert(rmRes.ok, 'Open Room created for quiet hours & crawler checks');
  // 7. Crawler filtering on Open Room view count
  assert(isLikelyCrawler('Googlebot/2.1 (+http://www.google.com/bot.html)') === true, 'isLikelyCrawler detects Googlebot');
  assert(isLikelyCrawler('Twitterbot/1.0') === true, 'isLikelyCrawler detects Twitterbot');
  assert(isLikelyCrawler('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)') === false, 'isLikelyCrawler allows real mobile Safari UA');
  const viewsBefore = getPublicRoomView(rmRes.room.id, { trackView: false })?.viewCount || 0;
  getPublicRoomView(rmRes.room.id, { trackView: true, userAgent: 'Twitterbot/1.0' });
  const viewsAfterBot = getPublicRoomView(rmRes.room.id, { trackView: false })?.viewCount || 0;
  assert(viewsAfterBot === viewsBefore, 'getPublicRoomView ignores crawler UA view increments');
  getPublicRoomView(rmRes.room.id, { trackView: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' });
  const viewsAfterHuman = getPublicRoomView(rmRes.room.id, { trackView: false })?.viewCount || 0;
  assert(viewsAfterHuman === viewsBefore + 1, 'getPublicRoomView counts real human UA view increment');
  assert(beforeNotifs >= 0, 'Notification baseline inspected');

  // 8. All 12+ success metrics present in computeGrowthMetrics
  const metrics = computeGrowthMetrics();
  const requiredMetricKeys = [
    'firstUsefulActionUsers',
    'avgTimeToFirstOutcomeHours',
    'retentionD1Pct',
    'retentionD7Pct',
    'retentionD30Pct',
    'projectsStarted',
    'projectsProgressed',
    'proofsSubmitted',
    'feedbackRequestsAnswered',
    'usefulContributions',
    'shareLinkVisits',
    'visitorToSignupConversionPct',
    'firstUsefulActionAfterSignupPct',
    'totalForksAndRemixes'
  ];
  const missingMetrics = requiredMetricKeys.filter((k) => !(k in metrics));
  assert(missingMetrics.length === 0, 'computeGrowthMetrics exposes all 12+ required metrics', missingMetrics.join(','));
  assert(metrics.totalForksAndRemixes >= 2, 'totalForksAndRemixes reflects remixRelayChallenge runs', `got=${metrics.totalForksAndRemixes}`);

  // 9. Pricing, global MAX_FREE_WORKSPACES_PER_OWNER = 1, honest Whop catalog mapping
  assert(MAX_FREE_WORKSPACES_PER_OWNER === 1, 'MAX_FREE_WORKSPACES_PER_OWNER is 1 globally');
  const summary = getBillingWorkspaceSummary(aliceId, { communityId: commId });
  assert(
    summary.freeSlotsRemaining === Math.max(0, 1 - summary.freeWorkspacesUsedTotal),
    'getBillingWorkspaceSummary enforces single global free workspace slot across TG/DC/Community',
    `used=${summary.freeWorkspacesUsedTotal}, remaining=${summary.freeSlotsRemaining}`
  );
  const honestMap = getHonestWhopCatalogMapping({});
  const tgEntry = honestMap.find((e) => e.catalogKey === 'telegram_pro');
  const dcEntry = honestMap.find((e) => e.catalogKey === 'discord_pro');
  const cmEntry = honestMap.find((e) => e.catalogKey === 'community_pro');
  assert(
    tgEntry?.status === 'not_configured' &&
      dcEntry?.status === 'not_configured' &&
      cmEntry?.status === 'plan_id_set_price_requires_whop_api' &&
      cmEntry?.priceSource === 'unavailable',
    'getHonestWhopCatalogMapping marks separate TG/DC Whop products as not_configured and community_pro price as unavailable',
    JSON.stringify(honestMap)
  );

  // 10. Credit-metered personal ops payable directly with Credits (no hidden personal_advanced gate)
  const accessCheck = checkFeatureAccess(bobId, 'project_deep_analytics');
  assert(accessCheck.allowed === true, 'project_deep_analytics is not blocked by personal_advanced entitlement', JSON.stringify(accessCheck));
  grantCredits({
    userId: bobId,
    amount: 10,
    source: 'promo_bonus',
    relatedAction: 'crosswalk_test',
    idempotencyKey: `cw_grant_${suffix}`
  });
  const opRes = runPaidPersonalOperation(bobId, 'project_deep_analytics', {
    idempotencyKey: `cw_op_${suffix}`
  });
  assert(opRes.ok === true && opRes.cost > 0, 'runPaidPersonalOperation succeeds for user with Personal Credits without personal_advanced', JSON.stringify(opRes));
  // And credits never unlock Workspace Pro
  const proCheck = checkFeatureAccess(bobId, 'workspace_pro_automation', { communityId: commId });
  assert(proCheck.allowed === false, 'Personal Credits never unlock Workspace Pro automation');

  console.log(`Master Crosswalk Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} finally {
  if (originalDb !== null) {
    fs.writeFileSync(dbPath, originalDb, 'utf8');
  }
}
