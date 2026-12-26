// Verification Suite: 3-Pillar Separation (Feature Access / Usage Limits / Credits)
// Covers all 14 required scenarios + tampering & API route authorization tests
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const DB_PATH = path.resolve('data/community_os_db.json');
const ORIGINAL_DB_BYTES = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;
process.env.NODE_ENV = 'test';

const { getDatabase, saveDatabase } = await import('../lib/db/store.ts');
const { createSession } = await import('../lib/services/auth.ts');
const { GET: getEconomy, POST: postEconomy } = await import('../app/api/economy/route.ts');
const {
  checkFeatureAccess,
  grantCredits,
  previewPaidPersonalOperation,
  runPaidPersonalOperation,
  getCreditWalletSummary,
  getActivePersonalBoost,
  getPersonalEconomySnapshot,
  expireStaleCredits,
  registerPersonalFileMeta,
  deletePersonalFileMeta
} = await import('../lib/services/personalEconomyService.ts');
const {
  createOpenProject,
  createOpenRoom,
  updateOpenRoomStatus
} = await import('../lib/services/growthEngineService.ts');
const {
  verifyCommunityEntitlement,
  applySubscriptionUpdate
} = await import('../lib/services/subscriptionService.ts');

function makeGetReq(token) {
  return new NextRequest('http://localhost:3000/api/economy', {
    method: 'GET',
    headers: {
      'Host': 'localhost:3000',
      'Cookie': `community_os_session=${token}`
    }
  });
}

function makePostReq(body, token) {
  return new NextRequest('http://localhost:3000/api/economy', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:3000',
      'Host': 'localhost:3000',
      'Cookie': `community_os_session=${token}`
    },
    body: JSON.stringify(body)
  });
}

let passed = 0;
function pass(msg) {
  passed += 1;
  console.log(`PASS: ${msg}`);
}

try {
  const now = new Date();
  const db = getDatabase();

  const makeUser = (id, name, email, role = 'user') => {
    db.users.push({
      id,
      name,
      email,
      avatar: '',
      bio: '',
      platformRole: role,
      createdAt: now.toISOString(),
      identities: {},
      passport: { displayName: name, isPublic: true, skills: [], endorsements: [], badges: [], verifiedOutcomes: 0, trustScore: 0, completedChallenges: 0 },
      privacy: { showEmail: false, allowDiscovery: true, allowMessages: true, showActivity: true }
    });
  };

  makeUser('u_ent_free', 'Free User', 'free@ent.test', 'user');
  makeUser('u_ent_rich', 'Rich NoBoost', 'rich@ent.test', 'user');
  makeUser('u_ent_boost', 'Boosted User', 'boost@ent.test', 'user');
  makeUser('u_ent_low', 'Boosted LowBal', 'low@ent.test', 'user');
  makeUser('u_ent_batch', 'Batch Tester', 'batch@ent.test', 'user');
  makeUser('u_ent_admin', 'Plat Admin', 'admin@ent.test', 'platform_admin');
  makeUser('u_ent_owner', 'WS Owner', 'owner@ent.test', 'community_owner');

  // Seed Boost records for Boosted User and Boosted LowBal
  db.personalBoosts.push(
    {
      id: 'pboost_ent_1',
      userId: 'u_ent_boost',
      source: 'referral_reward',
      startedAt: new Date(now.getTime() - 3600_000).toISOString(),
      expiresAt: new Date(now.getTime() + 7 * 86400_000).toISOString(),
      creditsGranted: 100,
      dailyCreditLimit: 20,
      status: 'active'
    },
    {
      id: 'pboost_ent_low',
      userId: 'u_ent_low',
      source: 'referral_reward',
      startedAt: new Date(now.getTime() - 3600_000).toISOString(),
      expiresAt: new Date(now.getTime() + 7 * 86400_000).toISOString(),
      creditsGranted: 0,
      dailyCreditLimit: 20,
      status: 'active'
    }
  );

  // Seed Community Workspaces for isolation checks (TG A, TG B, DC A)
  db.communities.push(
    {
      id: 'comm_ent_ws',
      name: 'Ent Multi WS',
      slug: 'ent-multi-ws',
      description: '',
      ownerId: 'u_ent_owner',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      privacyMode: 'public',
      telegramConfig: { connected: true, groupId: '-1009001001', groupTitle: 'TG A' },
      contributionCategories: [],
      settings: { requireEvidence: false, allowPublicPassport: true }
    },
    {
      id: 'comm_ent_ws_b',
      name: 'Ent TG B',
      slug: 'ent-tg-b',
      description: '',
      ownerId: 'u_ent_owner',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      privacyMode: 'public',
      telegramConfig: { connected: true, groupId: '-1009002002', groupTitle: 'TG B' },
      contributionCategories: [],
      settings: { requireEvidence: false, allowPublicPassport: true }
    }
  );
  saveDatabase(db);

  const tokFree = createSession('u_ent_free').rawToken;
  const tokRich = createSession('u_ent_rich').rawToken;
  const tokBoost = createSession('u_ent_boost').rawToken;
  const tokLow = createSession('u_ent_low').rawToken;
  const tokAdmin = createSession('u_ent_admin').rawToken;
  const tokOwner = createSession('u_ent_owner').rawToken;

  // Scenario 1: Free user opens free feature without Credits (0 deducted)
  assert.equal(checkFeatureAccess('u_ent_free', 'open_projects', { now }).allowed, true);
  assert.equal(checkFeatureAccess('u_ent_free', 'public_discovery', { now }).allowed, true);
  assert.equal(checkFeatureAccess('u_ent_free', 'focus_sprints', { now }).allowed, true);
  const pFree = createOpenProject('u_ent_free', { title: 'Free Starter Project', scope: 'personal' });
  assert.equal(pFree.ok, true);
  assert.equal(getCreditWalletSummary('u_ent_free', now).totalBalance, 0);
  pass('1. Free user opens and uses free features with 0 Credits deducted');

  // Scenario 2: Free user hits monthly limit & cannot bypass by closing/archiving (data kept)
  const r1 = createOpenRoom('u_ent_free', { type: 'help_decide', title: 'Logo Decision', question: 'Which logo looks clearer?', options: ['Option A', 'Option B'] });
  const r2 = createOpenRoom('u_ent_free', { type: 'review_work', title: 'UI Feedback', question: 'What should I improve first?' });
  assert.equal(r1.ok && r2.ok, true);
  updateOpenRoomStatus('u_ent_free', r1.room.id, 'closed');
  const r3 = createOpenRoom('u_ent_free', { type: 'brainstorm', title: 'Third Monthly Room', question: 'Should this be blocked?' });
  assert.equal(r3.ok, false);
  assert.equal(getDatabase().openRooms.some((r) => r.id === r1.room.id), true);
  pass('2. Monthly usage limit cannot be bypassed by closing/archiving and preserves data');

  // Scenario 3: User with 1000 Credits and NO personal_advanced Entitlement gets 403 on paid op (0 deducted)
  grantCredits({ userId: 'u_ent_rich', amount: 1000, source: 'admin_grant', idempotencyKey: 'g_rich_1000', now });
  assert.equal(getCreditWalletSummary('u_ent_rich', now).totalBalance, 1000);
  const resNoEnt = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'project_deep_analytics', idempotencyKey: 'rich_try_1' }, tokRich)
  );
  assert.equal(resNoEnt.status, 403);
  const jsonNoEnt = await resNoEnt.json();
  assert.equal(jsonNoEnt.code, 'personal_advanced_entitlement_required');
  assert.equal(getCreditWalletSummary('u_ent_rich', now).totalBalance, 1000);
  pass('3. User with 1000 Credits & no personal_advanced Entitlement receives 403 (0 Credits deducted)');

  // Scenario 4: User with personal_advanced Entitlement + sufficient Credits executes op successfully
  grantCredits({ userId: 'u_ent_boost', amount: 50, source: 'admin_grant', idempotencyKey: 'g_boost_50', now });
  const resOk = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'project_deep_analytics', idempotencyKey: 'boost_ok_1' }, tokBoost)
  );
  assert.equal(resOk.status, 200);
  const jsonOk = await resOk.json();
  assert.equal(jsonOk.success, true);
  assert.equal(jsonOk.cost, 1);
  assert.ok(typeof jsonOk.result.projectCount === 'number');
  assert.equal(getCreditWalletSummary('u_ent_boost', now).totalBalance, 49);
  pass('4. User with personal_advanced Entitlement + sufficient Credits executes op and deducts atomically');

  // Scenario 5: User with personal_advanced Entitlement + insufficient Credits keeps feature access, op returns 402
  const accessLow = checkFeatureAccess('u_ent_low', 'skill_proof_readiness_audit', { now });
  assert.equal(accessLow.allowed, true);
  const prevLow = previewPaidPersonalOperation('u_ent_low', 'skill_proof_readiness_audit', now);
  assert.equal(prevLow.entitlementAllowed, true);
  assert.equal(prevLow.canExecute, false);
  assert.equal(prevLow.reasonCode, 'insufficient_credits');
  const resLow = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'skill_proof_readiness_audit', idempotencyKey: 'low_fail_1' }, tokLow)
  );
  assert.equal(resLow.status, 402);
  pass('5. Entitlement remains accessible with 0 Credits while paid op returns 402 (canExecute: false)');

  // Scenario 6: Opening Premium tab (GET /api/economy) & preview_operation & check_feature_access deduct 0 Credits
  const balBefore = getCreditWalletSummary('u_ent_boost', now).totalBalance;
  const gRes = await getEconomy(makeGetReq(tokBoost));
  assert.equal(gRes.status, 200);
  const prevRes = await postEconomy(
    makePostReq({ action: 'preview_operation', operation: 'weekly_story_full_export' }, tokBoost)
  );
  assert.equal(prevRes.status, 200);
  const prevJson = await prevRes.json();
  assert.equal(prevJson.preview.cost, 10);
  assert.equal(prevJson.preview.currentBalance, balBefore);
  assert.equal(prevJson.preview.balanceAfterExecution, balBefore - 10);
  const featRes = await postEconomy(
    makePostReq({ action: 'check_feature_access', featureKey: 'advanced_personal_discovery' }, tokBoost)
  );
  assert.equal(featRes.status, 200);
  assert.equal(getCreditWalletSummary('u_ent_boost', now).totalBalance, balBefore);
  pass('6. GET /api/economy, preview_operation, and check_feature_access deduct 0 Credits');

  // Scenario 7: Repeating request with same idempotencyKey returns cached result (duplicate: true) & charges once
  const dupRes = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'project_deep_analytics', idempotencyKey: 'boost_ok_1' }, tokBoost)
  );
  assert.equal(dupRes.status, 200);
  const dupJson = await dupRes.json();
  assert.equal(dupJson.duplicate, true);
  assert.equal(dupJson.result.projectCount, jsonOk.result.projectCount);
  assert.equal(getCreditWalletSummary('u_ent_boost', now).totalBalance, 49);
  pass('7. Repeated idempotencyKey replays cached result once with no double deduction');

  // Scenario 8: Failed operation auto-refunds reserved Credits
  const failRes = runPaidPersonalOperation('u_ent_boost', 'skill_proof_readiness_audit', {
    idempotencyKey: 'boost_refund_1',
    forceFailForTest: true,
    now
  });
  assert.equal(failRes.ok, false);
  assert.equal(getCreditWalletSummary('u_ent_boost', now).totalBalance, 49);
  pass('8. Failed operation automatically refunds reserved Credits');

  // Scenario 9: Expired Boost reverts user to Free without deleting projects/rooms/files
  const fileRes = registerPersonalFileMeta('u_ent_boost', {
    fileName: 'keep-me.pdf',
    url: 'https://example.com/keep-me.pdf',
    kind: 'external_link'
  });
  assert.equal(fileRes.ok, true);
  createOpenProject('u_ent_boost', { title: 'Boost Era Project', scope: 'personal' });
  const after8d = new Date(now.getTime() + 8 * 86400_000);
  assert.equal(getActivePersonalBoost('u_ent_boost', after8d), null);
  assert.equal(checkFeatureAccess('u_ent_boost', 'project_deep_analytics', { now: after8d }).allowed, false);
  assert.equal(getDatabase().openProjects.some((p) => p.ownerId === 'u_ent_boost'), true);
  assert.equal(getDatabase().personalStorageFiles.some((f) => f.id === fileRes.file.id), true);
  pass('9. Expired Boost reverts user cleanly to Free while preserving all projects and files');

  // Scenario 10: Referral reward (Personal Boost) NEVER unlocks Workspace Pro / TG Pro / DC Pro / API / Automation
  for (const wsFeat of ['workspace_starter_management', 'workspace_pro_automation', 'workspace_pro_analytics', 'workspace_pro_api_webhooks']) {
    const chk = checkFeatureAccess('u_ent_boost', wsFeat, { now });
    assert.equal(chk.allowed, false, `Personal Boost must NOT unlock ${wsFeat}`);
    assert.equal(chk.reasonCode, 'workspace_entitlement_required');
  }
  const ownerWsCheck = verifyCommunityEntitlement('comm_ent_ws', 'advanced_automations', undefined, { scopeKey: 'telegram:-1009001001' });
  assert.equal(ownerWsCheck.allowed, false);
  pass('10. Personal Boost never unlocks Workspace Starter, Pro, API, or Automation');

  // Scenario 11: Expired Promotional Credits cannot be spent AND do not subtract from overlapping newer Promo batch!
  const t0 = new Date('2026-12-20T00:00:00.000Z');
  grantCredits({
    userId: 'u_ent_batch',
    amount: 30,
    source: 'promo_batch_1',
    idempotencyKey: 'batch_1',
    isPromo: true,
    expiresAt: new Date(t0.getTime() + 2 * 86400_000).toISOString(),
    now: t0
  });
  grantCredits({
    userId: 'u_ent_batch',
    amount: 50,
    source: 'promo_batch_2',
    idempotencyKey: 'batch_2',
    isPromo: true,
    expiresAt: new Date(t0.getTime() + 10 * 86400_000).toISOString(),
    now: t0
  });
  // Activate temporary boost for batch tester
  const dbB = getDatabase();
  dbB.personalBoosts.push({
    id: 'pboost_batch',
    userId: 'u_ent_batch',
    source: 'admin_grant',
    startedAt: t0.toISOString(),
    expiresAt: new Date(t0.getTime() + 15 * 86400_000).toISOString(),
    creditsGranted: 0,
    dailyCreditLimit: 20,
    status: 'active'
  });
  saveDatabase(dbB);
  // Spend 10 promo credits on Day 1 -> MUST drain from batch_1 (earliest expiry), leaving batch_1=20 and batch_2=50!
  const spendT0 = runPaidPersonalOperation('u_ent_batch', 'weekly_story_full_export', {
    idempotencyKey: 'batch_spend_1',
    now: new Date(t0.getTime() + 3600_000)
  });
  assert.equal(spendT0.ok, true);
  // Advance to Day 4 (batch_1 expired, batch_2 still active!)
  const t4 = new Date(t0.getTime() + 4 * 86400_000);
  expireStaleCredits('u_ent_batch', t4);
  const w4 = getCreditWalletSummary('u_ent_batch', t4);
  assert.equal(w4.promoBalance, 50, `Expected batch_2 to keep full 50 after batch_1 expired, got ${w4.promoBalance}`);
  pass('11. Overlapping promo batches replay FIFO accurately (expired batch spend never drains newer batch)');

  // Scenario 12: Workspace Pro on TG Group A grants zero Pro benefits to TG Group B or DC Server A
  applySubscriptionUpdate({
    communityId: 'comm_ent_ws',
    scopeKey: 'telegram:-1009001001',
    ownerUserId: 'u_ent_owner',
    provider: 'whop',
    tier: 'pro',
    status: 'active',
    providerSubscriptionId: 'sub_ent_tga',
    eventId: 'evt_ent_tga',
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: new Date(now.getTime() + 30 * 86400_000).toISOString(),
    amountUsd: 15,
    currency: 'USD',
    paymentStatus: 'paid'
  });
  assert.equal(verifyCommunityEntitlement('comm_ent_ws', 'advanced_automations', undefined, { scopeKey: 'telegram:-1009001001' }).allowed, true);
  assert.equal(verifyCommunityEntitlement('comm_ent_ws_b', 'advanced_automations', undefined, { scopeKey: 'telegram:-1009002002' }).allowed, false);
  assert.equal(verifyCommunityEntitlement('comm_ent_ws', 'advanced_automations', undefined, { scopeKey: 'discord:111222333444555666' }).allowed, false);
  pass('12. Workspace Pro on TG Group A grants zero benefits to TG Group B or Discord Server A');

  // Scenario 13 & 14: Workspace operations & over-limit NEVER deduct Personal Credits
  grantCredits({ userId: 'u_ent_owner', amount: 25, source: 'admin_grant', idempotencyKey: 'g_owner_25', now });
  const ownerBalBefore = getCreditWalletSummary('u_ent_owner', now).totalBalance;
  const dcBlocked = verifyCommunityEntitlement('comm_ent_ws', 'discord_server_connect', undefined, { scopeKey: 'discord:111222333444555666' });
  assert.equal(dcBlocked.allowed, false);
  assert.equal(getCreditWalletSummary('u_ent_owner', now).totalBalance, ownerBalBefore);
  assert.equal(getPersonalEconomySnapshot('u_ent_owner', now).wallet.workspaceBillingLinked, false);
  pass('13 & 14. Workspace operations and over-limit blocks never deduct Personal Credits');

  // Scenario 15: Tampering & Security Tests
  // Note: Scenario 9 intentionally expired pboost_ent_1 (persisted in DB); grant a fresh active boost for 15a-c
  const db15 = getDatabase();
  db15.personalBoosts.push({
    id: 'pboost_ent_15',
    userId: 'u_ent_boost',
    source: 'admin_grant',
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    creditsGranted: 0,
    dailyCreditLimit: 20,
    status: 'active'
  });
  saveDatabase(db15);
  // 15a: Client spoofing cost: 0 and tier: 'light' MUST be ignored
  const spoofRes = await postEconomy(
    makePostReq({
      action: 'run_operation',
      operation: 'weekly_story_full_export',
      cost: 0,
      tier: 'light',
      entitlement: 'personal_advanced',
      idempotencyKey: 'spoof_cost_1'
    }, tokBoost)
  );
  // Note: tokBoost now has 49 credits in DB; heavy op costs 10 (NOT 0!)
  const spoofJson = await spoofRes.json();
  assert.equal(spoofRes.status, 200);
  assert.equal(spoofJson.cost, 10);
  assert.equal(getCreditWalletSummary('u_ent_boost', now).totalBalance, 39);

  // 15b: Reusing idempotencyKey for a different operation -> 409
  const conflictRes = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'skill_proof_readiness_audit', idempotencyKey: 'boost_ok_1' }, tokBoost)
  );
  assert.equal(conflictRes.status, 409);

  // 15c: Reusing refunded idempotencyKey -> 409
  const refundReuseRes = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'skill_proof_readiness_audit', idempotencyKey: 'boost_refund_1' }, tokBoost)
  );
  assert.equal(refundReuseRes.status, 409);

  // 15d: Non-admin calling admin_* -> 403
  for (const adminAction of ['admin_update_limits', 'admin_update_credit_pricing', 'admin_grant_credits']) {
    const denyRes = await postEconomy(makePostReq({ action: adminAction, amount: 999, userId: 'u_ent_free' }, tokFree));
    assert.equal(denyRes.status, 403, `Expected 403 for non-admin calling ${adminAction}`);
  }
  // 15e: Admin calling admin_grant_credits succeeds
  const admGrant = await postEconomy(
    makePostReq({ action: 'admin_grant_credits', userId: 'u_ent_free', amount: 5, reason: 'Verified test grant', idempotencyKey: 'adm_g_free_5' }, tokAdmin)
  );
  assert.equal(admGrant.status, 200);
  // 15f: Cross-user file delete blocked
  assert.equal(deletePersonalFileMeta('u_ent_free', fileRes.file.id).ok, false);
  // 15g: Client cannot bypass personal_advanced via spoofed userId belonging to admin
  const spoofUser = await postEconomy(
    makePostReq({ action: 'run_operation', operation: 'project_deep_analytics', userId: 'u_ent_admin', idempotencyKey: 'spoof_uid_1' }, tokRich)
  );
  assert.equal(spoofUser.status, 403);
  pass('15. Tampering suite passed (cost/tier/entitlement/userId spoof ignored, 409 on key conflict/refund reuse, 403 admin RBAC, cross-user file delete blocked)');

  // Suppress unused variable lint
  assert.ok(tokOwner.length > 0);
  console.log(`\nALL ENTITLEMENTS, LIMITS, CREDITS & TAMPERING CHECKS PASSED (${passed}/${passed})`);
} finally {
  if (ORIGINAL_DB_BYTES !== null) {
    fs.writeFileSync(DB_PATH, ORIGINAL_DB_BYTES);
  } else if (fs.existsSync(DB_PATH)) {
    fs.unlinkSync(DB_PATH);
  }
}
