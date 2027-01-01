// Community OS — Verification Suite: Personal Free Limits, Credits Wallet, Referral Rewards & 1-Free-Workspace Isolation
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DB_PATH = path.resolve('data/community_os_db.json');
const ORIGINAL_DB_BYTES = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;
process.env.NODE_ENV = 'test';

const { getDatabase, saveDatabase } = await import('../lib/db/store.ts');
const {
  DEFAULT_PERSONAL_LIMITS_CONFIG,
  DEFAULT_CREDIT_PRICING_CONFIG,
  getPersonalLimitsConfig,
  updatePersonalLimitsConfig,
  getCreditPricingConfig,
  updateCreditPricingConfig,
  getPersonalUsageMetrics,
  checkPersonalQuota,
  registerPersonalFileMeta,
  deletePersonalFileMeta,
  grantCredits,
  reserveCredits,
  commitCreditReservation,
  refundCreditReservation,
  runPaidPersonalOperation,
  getCreditWalletSummary,
  attributeReferralSignup,
  refreshReferralQualification,
  getReferralRewardSummary,
  getActivePersonalBoost,
  getUtcMonthKey,
  getMonthResetIso,
  getUtcWeekKey,
  getWeekResetIso,
  expireStaleCredits
} = await import('../lib/services/personalEconomyService.ts');
const {
  createOpenProject,
  updateOpenProject,
  createOpenRoom,
  updateOpenRoomStatus,
  respondInOpenRoom,
  submitSkillProof,
  createSkillExchangeListing,
  createRelayChallenge,
  savePersonalPreferences
} = await import('../lib/services/growthEngineService.ts');
const {
  countOwnerFreeWorkspaces,
  verifyCommunityEntitlement,
  applySubscriptionUpdate
} = await import('../lib/services/subscriptionService.ts');
const { MAX_FREE_WORKSPACES_PER_OWNER } = await import('../lib/plans.ts');

let passed = 0;
function pass(msg) {
  passed += 1;
  console.log(`PASS: ${msg}`);
}

try {
  const db = getDatabase();
  const makeUser = (id, name, email, role = 'user', emailVerified = true, extra = {}) => {
    db.users.push({
      id,
      name,
      email,
      avatar: '',
      bio: '',
      platformRole: role,
      createdAt: new Date().toISOString(),
      identities: extra.identities || {},
      passport: { displayName: name, isPublic: true, skills: [], endorsements: [], badges: [], verifiedOutcomes: 0, trustScore: 0, completedChallenges: 0 },
      privacy: { showEmail: false, allowDiscovery: true, allowMessages: true, showActivity: true }
    });
    db.authAccounts.push({
      id,
      email,
      passwordHash: 'test',
      salt: 'test',
      emailVerified,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  };

  makeUser('u_admin', 'Platform Admin', 'admin@example.com', 'platform_admin');
  makeUser('u_a', 'User A', 'usera@example.com', 'user', true);
  makeUser('u_owner_b', 'Owner B', 'ownerb@example.com', 'community_owner', true);
  saveDatabase(db);

  // 1. Default central configs & platform_admin edit RBAC
  assert.equal(getPersonalLimitsConfig().activeOpenProjects, 3);
  assert.equal(getPersonalLimitsConfig().newOpenRoomsPerMonth, 2);
  assert.equal(getPersonalLimitsConfig().activeOpenRooms, 2);
  assert.equal(getPersonalLimitsConfig().maxResponsesPerRoom, 30);
  assert.equal(getPersonalLimitsConfig().challengesCreatedPerMonth, 2);
  assert.equal(getPersonalLimitsConfig().challengeParticipationsPerMonth, 10);
  assert.equal(getPersonalLimitsConfig().activeExchangeOffers, 1);
  assert.equal(getPersonalLimitsConfig().activeExchangeNeeds, 1);
  assert.equal(getPersonalLimitsConfig().newExchangeProposalsPerMonth, 5);
  assert.equal(getPersonalLimitsConfig().skillProofSubmissionsPerMonth, 2);
  assert.equal(getPersonalLimitsConfig().weeklyStoryPerWeek, 1);
  assert.equal(getPersonalLimitsConfig().personalStorageBytes, 100 * 1024 * 1024);
  assert.equal(getPersonalLimitsConfig().maxFileSizeBytes, 10 * 1024 * 1024);
  assert.equal(getCreditPricingConfig().tiers.light, 1);
  assert.equal(getCreditPricingConfig().tiers.medium, 5);
  assert.equal(getCreditPricingConfig().tiers.heavy, 10);
  assert.equal(updatePersonalLimitsConfig('u_a', { activeOpenProjects: 99 }).ok, false);
  assert.equal(updateCreditPricingConfig('u_a', { tiers: { light: 0 } }).ok, false);
  assert.equal(updatePersonalLimitsConfig('u_admin', { activeOpenProjects: 3 }).ok, true);
  pass('1. Central PersonalLimitsConfig & CreditPricingConfig defaults + platform_admin-only edit RBAC');

  // 2. Open Projects cap = 3, archive frees slot while keeping data, unarchive blocked past 3
  const p1 = createOpenProject('u_a', { title: 'Proj One', scope: 'personal' });
  const p2 = createOpenProject('u_a', { title: 'Proj Two', scope: 'personal' });
  const p3 = createOpenProject('u_a', { title: 'Proj Three', scope: 'personal' });
  assert.equal(p1.ok && p2.ok && p3.ok, true);
  const p4Blocked = createOpenProject('u_a', { title: 'Proj Four', scope: 'personal' });
  assert.equal(p4Blocked.ok, false);
  const arch = updateOpenProject('u_a', p1.project.id, { status: 'archived' });
  assert.equal(arch.ok, true);
  const p4Ok = createOpenProject('u_a', { title: 'Proj Four Allowed', scope: 'personal' });
  assert.equal(p4Ok.ok, true);
  assert.equal(getDatabase().openProjects.some((p) => p.id === p1.project.id), true); // Data preserved!
  const unarchBlocked = updateOpenProject('u_a', p1.project.id, { status: 'active' });
  assert.equal(unarchBlocked.ok, false);
  pass('2. Open Projects cap (3), archive frees slot with data retention, unarchive blocked over cap');

  // 3. Open Rooms: 2 active + 2/mo (closing frees active slot but does NOT refund monthly creation quota)
  const r1 = createOpenRoom('u_a', { type: 'help_decide', title: 'Logo Pick', question: 'Which logo?', options: ['A', 'B'] });
  const r2 = createOpenRoom('u_a', { type: 'review_work', title: 'UI Review', question: 'What to improve?' });
  assert.equal(r1.ok && r2.ok, true);
  assert.equal(createOpenRoom('u_a', { type: 'brainstorm', title: 'Third Room', question: 'Blocked?' }).ok, false);
  updateOpenRoomStatus('u_a', r1.room.id, 'closed');
  // Still blocked by monthly limit = 2/mo even after closing!
  assert.equal(createOpenRoom('u_a', { type: 'brainstorm', title: 'Third After Close', question: 'Still blocked?' }).ok, false);
  // UTC reset helper sanity
  assert.match(getUtcMonthKey(new Date('2026-12-24T00:00:00Z')), /^2026-12$/);
  assert.equal(getMonthResetIso(new Date('2026-12-24T00:00:00Z')), '2027-01-01T00:00:00.000Z');
  assert.match(getUtcWeekKey(new Date('2026-12-24T00:00:00Z')), /^2026-W\d{2}$/);
  assert.equal(getWeekResetIso(new Date('2026-12-24T00:00:00Z')).endsWith('T00:00:00.000Z'), true);
  pass('3. Open Rooms active + monthly creation quota anti-bypass & UTC reset timestamps');

  // 4. Room valid responses cap = 30
  for (let i = 1; i <= 30; i += 1) {
    const resp = respondInOpenRoom(r2.room.id, { authorName: `Guest ${i}`, body: `Great design suggestion #${i}` });
    assert.equal(resp.ok, true);
  }
  const resp31 = respondInOpenRoom(r2.room.id, { authorName: 'Guest 31', body: 'One too many response!' });
  assert.equal(resp31.ok, false);
  assert.equal(resp31.status, 429);
  pass('4. Open Room 30 valid responses cap enforced cleanly');

  // 5. Skill Proof (2/mo), Skill Exchange (1 offer + 1 need), Relay Challenges (2/mo)
  assert.equal(submitSkillProof('u_a', { domain: 'coding', skillName: 'TS', title: 'Proof One', explanation: 'Built a real typed service with tests.' }).ok, true);
  assert.equal(submitSkillProof('u_a', { domain: 'coding', skillName: 'SQL', title: 'Proof Two', explanation: 'Wrote consolidated idempotent migrations.' }).ok, true);
  assert.equal(submitSkillProof('u_a', { domain: 'coding', skillName: 'CSS', title: 'Proof Three', explanation: 'Blocked by monthly limit of 2.' }).ok, false);
  assert.equal(createSkillExchangeListing('u_a', { kind: 'offer', title: 'Offer One', description: 'Happy to review your frontend code.' }).ok, true);
  assert.equal(createSkillExchangeListing('u_a', { kind: 'offer', title: 'Offer Two', description: 'Blocked second active offer.' }).ok, false);
  assert.equal(createSkillExchangeListing('u_a', { kind: 'need', title: 'Need One', description: 'Looking for logo feedback.' }).ok, true);
  assert.equal(createSkillExchangeListing('u_a', { kind: 'need', title: 'Need Two', description: 'Blocked second active need.' }).ok, false);
  assert.equal(createRelayChallenge('u_a', { title: 'Ch One', description: 'Build a landing page in 30 minutes.' }).ok, true);
  assert.equal(createRelayChallenge('u_a', { title: 'Ch Two', description: 'Design a minimal card component.' }).ok, true);
  assert.equal(createRelayChallenge('u_a', { title: 'Ch Three', description: 'Blocked third monthly challenge.' }).ok, false);
  pass('5. Skill Proofs (2/mo), Skill Exchange (1 offer + 1 need), and Challenges (2/mo) enforced');

  // 6. Personal storage metadata cap (10 MB / file, 100 MB / user) + fail-closed 503 when storage unconfigured
  const prevSbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevSbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevSbBucket = process.env.SUPABASE_STORAGE_BUCKET;
  try {
    delete process.env.SUPABASE_STORAGE_BUCKET;
    const unconf = registerPersonalFileMeta('u_a', { fileName: 'mock1.png', sizeBytes: 1024, kind: 'uploaded_file' });
    assert.equal(unconf.ok, false);
    assert.equal(unconf.status, 503);

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.local';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
    process.env.SUPABASE_STORAGE_BUCKET = 'personal-files';
    assert.equal(registerPersonalFileMeta('u_a', { fileName: 'too_big.zip', sizeBytes: 11 * 1024 * 1024, kind: 'uploaded_file' }).ok, false);
    const f1 = registerPersonalFileMeta('u_a', { fileName: 'mock1.png', sizeBytes: 6 * 1024 * 1024, kind: 'uploaded_file' });
    assert.equal(f1.ok, true);
    assert.equal(getPersonalUsageMetrics('u_a').storageBytes.used, 6 * 1024 * 1024);
    assert.equal(deletePersonalFileMeta('u_a', f1.file.id).ok, true);
    assert.equal(getPersonalUsageMetrics('u_a').storageBytes.used, 0);
  } finally {
    if (prevSbUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevSbUrl;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (prevSbKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSbKey;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (prevSbBucket !== undefined) process.env.SUPABASE_STORAGE_BUCKET = prevSbBucket;
    else delete process.env.SUPABASE_STORAGE_BUCKET;
  }
  pass('6. Personal storage max file (10 MB), quota tracking, and 503 unconfigured check enforced');

  // 7. Credit-metered personal ops are payable directly with Personal Credits (402 at 0 balance, NOT blocked by personal_advanced)
  const zeroOp = runPaidPersonalOperation('u_a', 'project_deep_analytics');
  assert.equal(zeroOp.ok, false);
  assert.equal(zeroOp.status, 402); // 0 credits -> 402 insufficient credits
  const g1 = grantCredits({ userId: 'u_a', amount: 15, source: 'admin_test', idempotencyKey: 'g_u_a_1' });
  const g1Dup = grantCredits({ userId: 'u_a', amount: 15, source: 'admin_test', idempotencyKey: 'g_u_a_1' });
  assert.equal(g1.ok && g1Dup.duplicate, true);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 15);
  // With 15 Credits, u_a can pay directly for credit-metered ops (no hidden personal_advanced block!)
  const directOp = runPaidPersonalOperation('u_a', 'project_deep_analytics', { idempotencyKey: 'op_direct_credits_ok' });
  assert.equal(directOp.ok, true);
  assert.equal(directOp.cost, 1);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 14);
  // Refund test balance back to 15 so subsequent arithmetic assertions remain exact
  grantCredits({ userId: 'u_a', amount: 1, source: 'admin_test', idempotencyKey: 'g_u_a_restore_1' });
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 15);

  // Grant a temporary Personal Boost (NOT source='referral_reward') to exercise atomic execution ledger
  const dbBoost = getDatabase();
  dbBoost.personalBoosts.push({
    id: 'pboost_test_temp',
    userId: 'u_a',
    source: 'admin_grant',
    startedAt: new Date(Date.now() - 60000).toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    creditsGranted: 0,
    dailyCreditLimit: 20,
    status: 'active'
  });
  saveDatabase(dbBoost);

  const opFail = runPaidPersonalOperation('u_a', 'skill_proof_readiness_audit', { idempotencyKey: 'op_fail_1', forceFailForTest: true });
  assert.equal(opFail.ok, false);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 15); // Auto-refunded!
  const op1 = runPaidPersonalOperation('u_a', 'project_deep_analytics', { idempotencyKey: 'op_ok_1' });
  assert.equal(op1.ok, true);
  assert.equal(op1.cost, 1);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 14);
  const op1Dup = runPaidPersonalOperation('u_a', 'project_deep_analytics', { idempotencyKey: 'op_ok_1' });
  assert.equal(op1Dup.duplicate, true);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 14); // Idempotent: not double-charged!
  const opHeavy = runPaidPersonalOperation('u_a', 'weekly_story_full_export', { idempotencyKey: 'op_heavy_1' });
  assert.equal(opHeavy.ok, true);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 4);
  assert.ok(opHeavy.result.markdown.includes('# Weekly Personal Story'));
  const tooExpensive = runPaidPersonalOperation('u_a', 'skill_proof_readiness_audit', { idempotencyKey: 'op_nope' });
  assert.equal(tooExpensive.ok, false);
  assert.equal(tooExpensive.status, 402);
  assert.equal(getCreditWalletSummary('u_a').totalBalance, 4); // Never negative!

  // Clean up temporary boost before Test 8 (so referral reward non-stacking allows granting the real referral boost)
  const dbClean = getDatabase();
  dbClean.personalBoosts = dbClean.personalBoosts.filter((b) => b.id !== 'pboost_test_temp');
  saveDatabase(dbClean);
  pass('7. Credit-metered personal ops payable directly with credits (402 at 0 balance) + atomic ledger (idempotent, auto-refund, non-negative, real DB ops)');

  // 8. Referral Reward: 5 qualified friends -> 7d Personal Boost + 100 promo credits (20/day, 7d expiry, 60d cooldown, shared IP NOT auto-rejected!)
  const sharedDeviceHash = 'shared_office_wifi_hash_123';
  // Self referral blocked
  const selfRef = attributeReferralSignup({ referrerUserId: 'u_a', referredUserId: 'u_a' });
  assert.equal(selfRef.record.status, 'disqualified');
  assert.equal(selfRef.record.disqualificationReason, 'self_referral');
  // Duplicate email blocked
  makeUser('u_dup1', 'Dup 1', 'dup@example.com', 'user', true);
  makeUser('u_dup2', 'Dup 2', 'dup@example.com', 'user', true);
  saveDatabase(getDatabase());
  const dupRef = attributeReferralSignup({ referrerUserId: 'u_a', referredUserId: 'u_dup2' });
  assert.equal(dupRef.record.status, 'disqualified');
  assert.equal(dupRef.record.disqualificationReason, 'duplicate_identity');
  // 5 real distinct qualified friends (ALL sharing same office IP/device hash — MUST NOT auto-reject!)
  const baseNow = new Date();
  for (let i = 1; i <= 5; i += 1) {
    const uid = `u_friend_${i}`;
    makeUser(uid, `Friend ${i}`, `friend${i}@example.com`, 'user', true);
    saveDatabase(getDatabase());
    const attr = attributeReferralSignup({
      referrerUserId: 'u_a',
      referredUserId: uid,
      deviceSignalHash: sharedDeviceHash,
      now: baseNow
    });
    assert.equal(attr.ok, true);
    assert.equal(attr.record.status, 'pending'); // Not qualified yet (needs onboarding + meaningful action)
    // Immutable 1:1 re-attribution attempt ignored
    const reAttr = attributeReferralSignup({ referrerUserId: 'u_owner_b', referredUserId: uid, now: baseNow });
    assert.equal(reAttr.record.referrerUserId, 'u_a');
    // Complete onboarding + 1 meaningful action
    savePersonalPreferences(uid, { intents: ['build'], markOnboardingComplete: true });
    createOpenProject(uid, { title: `Friend ${i} Project`, scope: 'personal' });
    refreshReferralQualification(uid, { meaningfulActionType: 'project_created', now: baseNow });
  }
  const boost = getActivePersonalBoost('u_a', baseNow);
  assert.ok(boost, 'Expected 7-day Personal Boost to be granted after 5 qualified referrals');
  assert.equal(boost.creditsGranted, 100);
  assert.equal(boost.dailyCreditLimit, 20);
  const walletAfterBoost = getCreditWalletSummary('u_a', baseNow);
  assert.equal(walletAfterBoost.promoBalance, 100);
  assert.equal(walletAfterBoost.promoDailyLimit, 20);
  // Daily spend cap = 20 promo credits/day
  const s1 = runPaidPersonalOperation('u_a', 'weekly_story_full_export', { idempotencyKey: 'day_cap_1', now: baseNow });
  const s2 = runPaidPersonalOperation('u_a', 'weekly_story_full_export', { idempotencyKey: 'day_cap_2', now: baseNow });
  assert.equal(s1.ok && s2.ok, true);
  // 3rd heavy op (total 30 promo > 20/day limit; only 4 standard left so 10 needed > 4 standard -> blocked!)
  const s3 = runPaidPersonalOperation('u_a', 'weekly_story_full_export', { idempotencyKey: 'day_cap_3', now: baseNow });
  assert.equal(s3.ok, false);
  // Expiry after 8 days reverts cleanly without deleting data
  const after8Days = new Date(baseNow.getTime() + 8 * 86400000);
  assert.equal(getActivePersonalBoost('u_a', after8Days), null);
  expireStaleCredits('u_a', after8Days);
  const walletAfterExp = getCreditWalletSummary('u_a', after8Days);
  assert.equal(walletAfterExp.promoBalance, 0);
  assert.equal(walletAfterExp.standardBalance, 4); // Non-promo untouched
  assert.equal(getDatabase().openProjects.length >= 8, true); // Zero data deleted!
  // 60-day cooldown active
  const refSum = getReferralRewardSummary('u_a', after8Days);
  assert.ok(refSum.cooldownUntil, '60-day cooldown must be active');
  // Non-PII check
  const serializedRef = JSON.stringify(refSum);
  assert.equal(serializedRef.includes('friend1@example.com'), false);
  pass('8. Referral Reward (5 qualified -> 7d Boost + 100 promo, 20/day cap, shared IP allowed, expiry clean, 60d cooldown, non-PII)');

  // 9. Strict 4-scope separation: Owner B has 1 Free Workspace max, Personal Boost NEVER grants Workspace Pro
  assert.equal(MAX_FREE_WORKSPACES_PER_OWNER, 1);
  const db2 = getDatabase();
  db2.communities = db2.communities.filter((c) => c.id !== 'comm_b1');
  if (db2.communityConnections) {
    db2.communityConnections = db2.communityConnections.filter((cc) => cc.communityId !== 'comm_b1');
  }
  db2.communities.push({
    id: 'comm_b1',
    name: 'Owner B TG Group',
    slug: 'owner-b-tg',
    description: '',
    ownerId: 'u_owner_b',
    createdAt: baseNow.toISOString(),
    updatedAt: baseNow.toISOString(),
    privacyMode: 'public',
    telegramConfig: { connected: true, groupId: '-100777888999', groupTitle: 'Owner B TG' },
    contributionCategories: [{ id: 'cat_core', name: 'Core', description: '', requiresReview: true }],
    settings: { requireEvidence: false, allowPublicPassport: true }
  });
  saveDatabase(db2);
  // Owner B has 1 Free Workspace (TG)
  const bFree = countOwnerFreeWorkspaces('u_owner_b');
  assert.equal(bFree.freeCount, 1);
  // Trying to connect a 2nd unsubscribed workspace (DC) is blocked!
  const dcBlocked = verifyCommunityEntitlement('comm_b1', 'discord_server_connect', undefined, { scopeKey: 'discord:998877665544332211' });
  assert.equal(dcBlocked.allowed, false);
  // Confirm User A's Personal Boost does NOT make Owner B's workspace Pro
  const commBCheck = verifyCommunityEntitlement('comm_b1', 'advanced_automations', undefined, { scopeKey: 'telegram:-100777888999' });
  assert.equal(commBCheck.allowed, false);
  // Activate independent Pro subscription strictly on Owner B's TG workspace
  applySubscriptionUpdate({
    communityId: 'comm_b1',
    scopeKey: 'telegram:-100777888999',
    ownerUserId: 'u_owner_b',
    provider: 'whop',
    tier: 'pro',
    status: 'active',
    providerSubscriptionId: 'sub_b_tg_1',
    eventId: 'evt_econ_b_tg_1',
    currentPeriodStart: baseNow.toISOString(),
    currentPeriodEnd: new Date(Date.now() + 30 * 86400000).toISOString(),
    amountUsd: 15,
    currency: 'USD',
    paymentStatus: 'paid'
  });
  // TG is now Pro, so DC is NOT covered by TG's Pro — DC must have its own subscription!
  const tgPro = verifyCommunityEntitlement('comm_b1', 'advanced_automations', undefined, { scopeKey: 'telegram:-100777888999' });
  assert.equal(tgPro.allowed, true);
  const dcNotPro = verifyCommunityEntitlement('comm_b1', 'advanced_automations', undefined, { scopeKey: 'discord:998877665544332211' });
  assert.equal(dcNotPro.allowed, false);
  pass('9. Strict 4-scope separation & 1 Free Workspace per owner verified (TG Pro never covers DC)');

  console.log(`\nALL ECONOMY, CREDITS & REFERRAL CHECKS PASSED (${passed}/${passed})`);
} finally {
  if (ORIGINAL_DB_BYTES !== null) {
    fs.writeFileSync(DB_PATH, ORIGINAL_DB_BYTES);
  } else if (fs.existsSync(DB_PATH)) {
    fs.unlinkSync(DB_PATH);
  }
}
