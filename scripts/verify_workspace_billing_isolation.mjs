// Comprehensive 15-point verification suite for Strict Per-Workspace Independent Billing Isolation
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DB_PATH = path.resolve('data/community_os_db.json');
const ORIGINAL_DB_BYTES = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;

const { getDatabase, saveDatabase, dbOperations } = await import('../lib/db/store.ts');
const {
  getCommunitySubscription,
  getCommunityEntitlements,
  getBillingWorkspaceSummary,
  getBillingTargetsForOwner,
  getScopedPaymentHistory,
  verifyCommunityEntitlement,
  downgradeToFree,
  trackWorkspaceMonthlyActiveMember,
  createWhopCheckoutSession
} = await import('../lib/services/subscriptionService.ts');
const {
  createOwnerChallenge,
  createOwnerCommunityTeam,
  createOwnerCustomBadge,
  exportCommunityExperienceCsv
} = await import('../lib/services/experienceService.ts');
const { verifyWhopWebhook, processVerifiedPaymentEvent } = await import('../lib/services/paymentService.ts');

const TEST_SECRET = 'whsec_' + Buffer.from('test_billing_isolation_secret_32bytes!').toString('base64');
const TEST_ENV = {
  NODE_ENV: 'test',
  WHOP_WEBHOOK_SECRET: TEST_SECRET,
  WHOP_PRO_PLAN_ID: 'plan_EnLTk9EEABS5m',
  APP_URL: 'https://community-outcome.test'
};

function signWhopPayload(bodyObj, eventId, tsSec = Math.floor(Date.now() / 1000)) {
  const rawBody = JSON.stringify(bodyObj);
  const keyBuf = Buffer.from(TEST_SECRET.replace(/^whsec_/, ''), 'base64');
  const sigB64 = crypto.createHmac('sha256', keyBuf).update(`${eventId}.${tsSec}.${rawBody}`).digest('base64');
  return {
    rawBody,
    headers: {
      'webhook-id': eventId,
      'webhook-timestamp': String(tsSec),
      'webhook-signature': `v1,${sigB64}`
    }
  };
}

let passed = 0;
function pass(label) {
  passed += 1;
  console.log(`PASS [${passed}]: ${label}`);
}

try {
  // Isolate on clean fixture inside current in-memory DB + restore file byte-for-byte in finally
  const db = getDatabase();
  const ownerId = `usr_iso_owner_${Date.now()}`;
  const commId = `comm_iso_${Date.now()}`;
  const tgA = `-1009911001`;
  const tgB = `-1009911002`;
  const dcA = `881100112233445566`;
  const scopeTgA = `telegram:${tgA}`;
  const scopeTgB = `telegram:${tgB}`;
  const scopeDcA = `discord:${dcA}`;
  const nowIso = new Date().toISOString();

  db.users.push({
    id: ownerId,
    name: 'Isolation Test Owner',
    email: `iso_${Date.now()}@example.com`,
    passwordHash: 'not_used',
    platformRole: 'community_owner',
    identities: {},
    verifiedSkills: [],
    createdAt: nowIso
  });

  db.communities.push({
    id: commId,
    name: 'Multi-Workspace Hub',
    slug: `iso-hub-${Date.now()}`,
    description: 'Isolation test hub',
    category: 'Testing',
    avatar: '',
    coverImage: '',
    ownerId,
    rules: [],
    discordConfig: { connected: true, status: 'connected', serverId: dcA, serverName: 'Discord Server A' },
    telegramConfig: { connected: true, status: 'connected', groupId: tgA, groupTitle: 'Telegram Group A' },
    connectedTelegramGroups: [
      { id: `tg_conn_a`, groupId: tgA, groupTitle: 'Telegram Group A', status: 'connected', connectedAt: nowIso },
      { id: `tg_conn_b`, groupId: tgB, groupTitle: 'Telegram Group B', status: 'connected', connectedAt: nowIso }
    ],
    connectedDiscordServers: [
      { id: `dc_conn_a`, serverId: dcA, serverName: 'Discord Server A', status: 'connected', connectedAt: nowIso }
    ],
    contributionCategories: [],
    createdAt: nowIso
  });
  saveDatabase(db);

  // Baseline check: all 3 scopes start independent & Free
  assert.equal(getCommunitySubscription(commId, scopeTgA).tier, 'free');
  assert.equal(getCommunitySubscription(commId, scopeTgB).tier, 'free');
  assert.equal(getCommunitySubscription(commId, scopeDcA).tier, 'free');

  // Test 1: Buying TG Group A activates A ONLY
  const t1 = Math.floor(Date.now() / 1000) - 60;
  const evA = signWhopPayload(
    {
      action: 'payment.succeeded',
      created_at: new Date(t1 * 1000).toISOString(),
      data: {
        id: 'mem_tga_001',
        membership_id: 'mem_tga_001',
        plan_id: 'plan_EnLTk9EEABS5m',
        final_amount: 1500,
        currency: 'USD',
        amount_in_cents: true,
        renewal_period_start: new Date(t1 * 1000).toISOString(),
        renewal_period_end: new Date((t1 + 30 * 86400) * 1000).toISOString(),
        metadata: { community_id: commId, scope_key: scopeTgA, owner_user_id: ownerId }
      }
    },
    'evt_iso_tga_paid_1',
    t1
  );
  const vA = verifyWhopWebhook(evA.rawBody, evA.headers, TEST_ENV);
  assert.equal(vA.valid, true, `TG A webhook should be valid: ${vA.error}`);
  assert.equal(vA.amountUsd, 15);
  const pA = processVerifiedPaymentEvent(vA);
  assert.equal(pA.success, true);
  assert.equal(getCommunitySubscription(commId, scopeTgA).tier, 'pro');
  assert.equal(getCommunitySubscription(commId, scopeTgA).status, 'active');
  assert.equal(verifyCommunityEntitlement(commId, 'scheduled_publishing', undefined, { scopeKey: scopeTgA }).allowed, true);
  pass('1. Buying TG Group A activates TG Group A ONLY (Pro active, amount $15.00)');

  // Test 2: TG Group B gets ZERO Pro benefit from A
  assert.equal(getCommunitySubscription(commId, scopeTgB).tier, 'free');
  assert.equal(getCommunityEntitlements(commId, scopeTgB).maxMonthlyActiveMembers, 100);
  assert.equal(verifyCommunityEntitlement(commId, 'scheduled_publishing', undefined, { scopeKey: scopeTgB }).allowed, false);
  pass('2. TG Group B gets ZERO Pro benefit from TG Group A');

  // Test 3: Discord Server A gets ZERO Pro benefit from TG Group A
  assert.equal(getCommunitySubscription(commId, scopeDcA).tier, 'free');
  assert.equal(getCommunityEntitlements(commId, scopeDcA).maxMonthlyActiveMembers, 100);
  assert.equal(verifyCommunityEntitlement(commId, 'api_webhooks', undefined, { scopeKey: scopeDcA }).allowed, false);
  pass('3. Discord Server A gets ZERO Pro benefit from TG Group A');

  // Test 4: Switching/inspecting workspaces creates 0 checkouts and 0 state leaks
  const checkoutsBefore = (getDatabase().pendingCheckouts || []).length;
  const sumA = getBillingWorkspaceSummary(ownerId, { communityId: commId, scopeKey: scopeTgA });
  const sumB = getBillingWorkspaceSummary(ownerId, { communityId: commId, scopeKey: scopeTgB });
  const sumDc = getBillingWorkspaceSummary(ownerId, { communityId: commId, scopeKey: scopeDcA });
  assert.equal(sumA.effectiveTier, 'pro');
  assert.equal(sumB.effectiveTier, 'free');
  assert.equal(sumDc.effectiveTier, 'free');
  assert.equal((getDatabase().pendingCheckouts || []).length, checkoutsBefore);
  pass('4. Switching/inspecting workspaces creates 0 checkouts and 0 state leaks');

  // Test 5: Buying Workspace 2 (Discord Server A) creates a second independent subscription
  const t2 = t1 + 10;
  const evDc = signWhopPayload(
    {
      action: 'payment.succeeded',
      created_at: new Date(t2 * 1000).toISOString(),
      data: {
        id: 'mem_dca_002',
        membership_id: 'mem_dca_002',
        plan_id: 'plan_EnLTk9EEABS5m',
        final_amount: 1500,
        currency: 'USD',
        amount_in_cents: true,
        renewal_period_start: new Date(t2 * 1000).toISOString(),
        renewal_period_end: new Date((t2 + 30 * 86400) * 1000).toISOString(),
        metadata: { community_id: commId, scope_key: scopeDcA, owner_user_id: ownerId }
      }
    },
    'evt_iso_dca_paid_2',
    t2
  );
  const vDc = verifyWhopWebhook(evDc.rawBody, evDc.headers, TEST_ENV);
  assert.equal(vDc.valid, true);
  assert.equal(processVerifiedPaymentEvent(vDc).success, true);
  const subTgA = getCommunitySubscription(commId, scopeTgA);
  const subDcA = getCommunitySubscription(commId, scopeDcA);
  assert.equal(subDcA.tier, 'pro');
  assert.notEqual(subTgA.id, subDcA.id);
  assert.notEqual(subTgA.providerSubscriptionId, subDcA.providerSubscriptionId);
  const targets = getBillingTargetsForOwner(ownerId, 15, 'USD');
  assert.equal(targets.find((t) => t.scopeKey === scopeTgA)?.priceMonthlyUsd, 15);
  assert.equal(targets.find((t) => t.scopeKey === scopeDcA)?.priceMonthlyUsd, 15);
  assert.equal(targets.find((t) => t.scopeKey === scopeTgB)?.priceMonthlyUsd, 0);
  pass('5. Buying DC Server A creates a 2nd independent subscription with independent price');

  // Test 6: Failed payment on TG Group B never activates Pro
  const t3 = t2 + 10;
  const evFail = signWhopPayload(
    {
      action: 'payment.failed',
      created_at: new Date(t3 * 1000).toISOString(),
      data: {
        id: 'mem_tgb_fail',
        plan_id: 'plan_EnLTk9EEABS5m',
        amount: 15,
        currency: 'USD',
        metadata: { community_id: commId, scope_key: scopeTgB, owner_user_id: ownerId }
      }
    },
    'evt_iso_tgb_fail_1',
    t3
  );
  const vFail = verifyWhopWebhook(evFail.rawBody, evFail.headers, TEST_ENV);
  assert.equal(vFail.valid, true);
  assert.equal(vFail.tier, 'free');
  processVerifiedPaymentEvent(vFail);
  assert.equal(getCommunitySubscription(commId, scopeTgB).tier, 'free');
  assert.equal(getCommunitySubscription(commId, scopeTgB).status, 'past_due');
  pass('6. Failed payment on TG Group B sets past_due and NEVER activates Pro');

  // Test 7: Duplicate webhook is strictly idempotent
  const evCountBefore = getDatabase().webhookEvents.length;
  const dupRes = processVerifiedPaymentEvent(vA);
  assert.equal(dupRes.success, true);
  assert.equal(dupRes.duplicate, true);
  assert.equal(getDatabase().webhookEvents.length, evCountBefore);
  pass('7. Duplicate webhook creates 0 duplicate subscriptions/events');

  // Test 8: Out-of-order delayed webhook cannot corrupt newer state
  const oldTs = t1 - 3600;
  const evOld = signWhopPayload(
    {
      action: 'membership.expired',
      created_at: new Date(oldTs * 1000).toISOString(),
      data: {
        id: 'mem_tga_001',
        plan_id: 'plan_EnLTk9EEABS5m',
        metadata: { community_id: commId, scope_key: scopeTgA, owner_user_id: ownerId }
      }
    },
    'evt_iso_tga_stale_old',
    Math.floor(Date.now() / 1000)
  );
  const vOld = verifyWhopWebhook(evOld.rawBody, evOld.headers, TEST_ENV);
  assert.equal(vOld.valid, true);
  const oldRes = processVerifiedPaymentEvent(vOld);
  assert.equal(oldRes.ignoredOutOfOrder, true);
  assert.equal(getCommunitySubscription(commId, scopeTgA).tier, 'pro');
  pass('8. Delayed/out-of-order webhook ignored without corrupting newer Pro state');

  // Test 9: Cancelling TG Group A does NOT cancel DC Server A
  downgradeToFree(commId, 'owner_requested_cancel', {
    cancelAtPeriodEnd: false,
    ownerUserId: ownerId,
    scopeKey: scopeTgA
  });
  assert.equal(getCommunitySubscription(commId, scopeTgA).tier, 'free');
  assert.equal(getCommunitySubscription(commId, scopeTgA).status, 'canceled');
  assert.equal(getCommunitySubscription(commId, scopeDcA).tier, 'pro');
  assert.equal(getCommunitySubscription(commId, scopeDcA).status, 'active');
  pass('9. Cancelling TG Group A leaves DC Server A Pro & active');

  // Test 10: Expiring TG Group A does NOT change DC Server A permissions/data
  downgradeToFree(commId, 'period_expired', {
    cancelAtPeriodEnd: false,
    ownerUserId: ownerId,
    scopeKey: scopeTgA
  });
  assert.equal(getCommunitySubscription(commId, scopeTgA).tier, 'free');
  assert.equal(verifyCommunityEntitlement(commId, 'api_webhooks', undefined, { scopeKey: scopeDcA }).allowed, true);
  assert.ok(getDatabase().communities.some((c) => c.id === commId));
  pass('10. Expiring TG Group A keeps DC Server A entitlements & all data intact');

  // Test 11: Tampering / wrong owner / unresolvable workspace fails closed
  const evTamper = signWhopPayload(
    {
      action: 'payment.succeeded',
      data: {
        id: 'mem_tamper',
        plan_id: 'plan_EnLTk9EEABS5m',
        metadata: { community_id: commId, scope_key: scopeTgB, owner_user_id: 'usr_attacker_999' }
      }
    },
    'evt_iso_tamper_1'
  );
  const vTamper = verifyWhopWebhook(evTamper.rawBody, evTamper.headers, TEST_ENV);
  assert.equal(vTamper.valid, false);
  assert.equal(vTamper.statusCode, 403);

  const evNoTarget = signWhopPayload(
    {
      action: 'payment.succeeded',
      data: {
        id: 'mem_orphan',
        plan_id: 'plan_EnLTk9EEABS5m',
        metadata: { owner_user_id: ownerId }
      }
    },
    'evt_iso_orphan_1'
  );
  const vNoTarget = verifyWhopWebhook(evNoTarget.rawBody, evNoTarget.headers, TEST_ENV);
  assert.equal(vNoTarget.valid, false);
  assert.equal(vNoTarget.statusCode, 400);
  pass('11. Owner tampering (403) and missing workspace scope (400) fail closed');

  // Test 12: Scoped Payment History strictly isolates events
  const histTgA = getScopedPaymentHistory(commId, scopeTgA);
  const histDcA = getScopedPaymentHistory(commId, scopeDcA);
  const histTgB = getScopedPaymentHistory(commId, scopeTgB);
  assert.ok(histTgA.some((h) => h.eventId === 'evt_iso_tga_paid_1'));
  assert.ok(!histTgA.some((h) => h.eventId === 'evt_iso_dca_paid_2'));
  assert.ok(histDcA.some((h) => h.eventId === 'evt_iso_dca_paid_2'));
  assert.ok(!histDcA.some((h) => h.eventId === 'evt_iso_tga_paid_1'));
  assert.ok(histTgB.some((h) => h.eventId === 'evt_iso_tgb_fail_1'));
  assert.ok(!histTgB.some((h) => h.eventId === 'evt_iso_tga_paid_1'));
  pass('12. Scoped payment history isolates events strictly per workspace');

  // Test 13: Max 1 Free Community Workspace per owner account (extra unsubscribed workspaces require their own independent Pro plan)
  // At this point in the suite, scopeTgA and scopeDcA are Pro, and scopeTgB is the owner's 1 Free workspace.
  assert.equal(verifyCommunityEntitlement(commId, 'telegram_group_connect', undefined, { scopeKey: scopeTgA }).allowed, true);
  assert.equal(verifyCommunityEntitlement(commId, 'discord_server_connect', undefined, { scopeKey: scopeDcA }).allowed, true);
  assert.equal(verifyCommunityEntitlement(commId, 'telegram_group_connect', undefined, { scopeKey: scopeTgB }).allowed, true);
  const secondFreeCheck = verifyCommunityEntitlement(commId, 'telegram_group_connect', undefined, { scopeKey: 'telegram:-1009911099' });
  assert.equal(secondFreeCheck.allowed, false);
  assert.ok(secondFreeCheck.upgradeUrl && secondFreeCheck.upgradeUrl.includes('scopeKey='));
  const secondFreeDcCheck = verifyCommunityEntitlement(commId, 'discord_server_connect', undefined, { scopeKey: 'discord:991122334455667788' });
  assert.equal(secondFreeDcCheck.allowed, false);
  pass('13. Max 1 Free workspace per owner enforced; Pro workspaces do NOT grant free extra slots');

  // Test 14: MAM quota strictly isolated per workspace
  const mamDc = await trackWorkspaceMonthlyActiveMember({
    ownerUserId: ownerId,
    communityId: commId,
    scopeKey: scopeDcA,
    platform: 'discord',
    externalUserId: 'dc_user_777',
    explicitEnv: TEST_ENV
  });
  const mamTgB = await trackWorkspaceMonthlyActiveMember({
    ownerUserId: ownerId,
    communityId: commId,
    scopeKey: scopeTgB,
    platform: 'telegram',
    externalUserId: 'tg_user_888',
    explicitEnv: TEST_ENV
  });
  assert.equal(mamDc.mamLimit, 1000);
  assert.equal(mamTgB.mamLimit, 100);
  assert.equal(mamDc.currentCount, 1);
  assert.equal(mamTgB.currentCount, 1);
  pass('14. MAM caps & counts strictly isolated per workspace (DC A Pro=1000, TG B Free=100)');

  // Test 15: Pending checkout sets status pending_payment without granting Pro
  await createWhopCheckoutSession({
    ownerUserId: ownerId,
    communityId: commId,
    scopeKey: scopeTgB,
    email: 'iso@example.com',
    explicitEnv: { ...TEST_ENV, WHOP_ALLOW_DIRECT_CHECKOUT: 'true' }
  });
  assert.equal(getCommunitySubscription(commId, scopeTgB).tier, 'free');
  assert.equal(getCommunitySubscription(commId, scopeTgB).status, 'pending_payment');
  pass('15. Creating checkout sets pending_payment without granting Pro');

  // Static SQL migration check (consolidated migration)
  const sqlConsolidated = fs.readFileSync('supabase/migrations/20261224_consolidated_growth_and_workspace_billing.sql', 'utf8');
  assert.ok(sqlConsolidated.includes('COUNT(DISTINCT') && sqlConsolidated.includes('service_role'));
  assert.ok(
    sqlConsolidated.includes('pending_payment') &&
      sqlConsolidated.includes('payment_verification') &&
      sqlConsolidated.includes('suspended') &&
      sqlConsolidated.includes('scope_key') &&
      sqlConsolidated.includes('ORDER BY connected_at ASC, id ASC') &&
      sqlConsolidated.includes('REVOKE ALL ON TABLE public.%I FROM anon, authenticated') &&
      !/DROP\s+TABLE\s+(?!IF\s+EXISTS\s+public\.workspace_migration_review)/i.test(sqlConsolidated.replace(/--.*$/gm, ''))
  );
  pass('16. Additive reversible consolidated SQL migration 20261224 verified statically');

  // Test 17: Scoped Pro Studio / Experience isolation + cross-community scopeKey hijack rejection
  const proFeatures = [
    'scheduled_publishing',
    'api_webhooks',
    'custom_branding',
    'advanced_automations',
    'experience_custom_challenges',
    'experience_team_competitions',
    'experience_custom_badges',
    'experience_export_reports'
  ];
  for (const feat of proFeatures) {
    assert.equal(
      verifyCommunityEntitlement(commId, feat, undefined, { scopeKey: scopeDcA }).allowed,
      true,
      `Expected ${feat} allowed in Pro DC Server A`
    );
    assert.equal(
      verifyCommunityEntitlement(commId, feat, undefined, { scopeKey: scopeTgB }).allowed,
      false,
      `Expected ${feat} blocked in Free TG Group B`
    );
  }
  // Cross-community hijack: a different community passing DC Server A's Pro scopeKey MUST fail closed
  const foreignCommId = 'comm_iso_foreign_attacker';
  assert.equal(getCommunitySubscription(foreignCommId, scopeDcA).tier, 'free');
  assert.equal(
    verifyCommunityEntitlement(foreignCommId, 'api_webhooks', undefined, { scopeKey: scopeDcA }).allowed,
    false
  );
  // Experience Pro functions respect scopeKey
  assert.equal(
    createOwnerChallenge({
      communityId: commId,
      scopeKey: scopeDcA,
      actorId: ownerId,
      title: 'DC A Pro Monthly Sprint',
      mode: 'individual',
      schedule: 'monthly',
      metric: 'verified_contributions',
      targetCount: 10
    }).ok,
    true
  );
  assert.equal(
    createOwnerChallenge({
      communityId: commId,
      scopeKey: scopeTgB,
      actorId: ownerId,
      title: 'TG B Blocked Monthly Sprint',
      mode: 'individual',
      schedule: 'monthly',
      metric: 'verified_contributions',
      targetCount: 10
    }).ok,
    false
  );
  assert.equal(
    createOwnerCommunityTeam({ communityId: commId, scopeKey: scopeDcA, actorId: ownerId, name: 'Alpha Team' }).ok,
    true
  );
  assert.equal(
    createOwnerCommunityTeam({ communityId: commId, scopeKey: scopeTgB, actorId: ownerId, name: 'Beta Blocked' }).ok,
    false
  );
  assert.equal(
    createOwnerCustomBadge({
      communityId: commId,
      scopeKey: scopeDcA,
      actorId: ownerId,
      title: 'DC Champion',
      description: 'Awarded in DC A Pro',
      criteriaType: 'manual_award'
    }).ok,
    true
  );
  assert.equal(
    createOwnerCustomBadge({
      communityId: commId,
      scopeKey: scopeTgB,
      actorId: ownerId,
      title: 'TG Blocked Badge',
      description: 'Should fail',
      criteriaType: 'manual_award'
    }).ok,
    false
  );
  assert.equal(exportCommunityExperienceCsv(commId, ownerId, scopeDcA).ok, true);
  assert.equal(exportCommunityExperienceCsv(commId, ownerId, scopeTgB).ok, false);
  pass('17. Pro Studio & Experience Pro strictly scoped to Pro DC A, blocked in Free TG B, and foreign scopeKey hijack rejected');

  // Test 18: Scheduled posts & API keys persist scopeKey and processDueScheduledPosts enforces per-scope Pro
  const pastIso = new Date(Date.now() - 60_000).toISOString();
  const proPost = dbOperations.createScheduledPost({
    communityId: commId,
    scopeKey: scopeDcA,
    authorId: ownerId,
    title: 'Pro DC A Scheduled',
    message: 'Should publish',
    scheduledFor: pastIso,
    channels: { inApp: true, discord: false, telegram: false }
  });
  const freePost = dbOperations.createScheduledPost({
    communityId: commId,
    scopeKey: scopeTgB,
    authorId: ownerId,
    title: 'Free TG B Scheduled',
    message: 'Should fail',
    scheduledFor: pastIso,
    channels: { inApp: true, discord: false, telegram: false }
  });
  assert.equal(proPost.scopeKey, scopeDcA);
  assert.equal(freePost.scopeKey, scopeTgB);
  const schedRes = await dbOperations.processDueScheduledPosts(TEST_ENV, commId);
  assert.equal(schedRes.processed, 2);
  assert.equal(schedRes.published, 1);
  assert.equal(schedRes.failed, 1);
  const afterDb = getDatabase();
  assert.equal(afterDb.scheduledPosts.find((p) => p.id === proPost.id)?.status, 'published');
  assert.equal(afterDb.scheduledPosts.find((p) => p.id === freePost.id)?.status, 'failed');
  const mintedKey = dbOperations.createCommunityApiKey({
    communityId: commId,
    scopeKey: scopeDcA,
    name: 'DC A Key',
    createdBy: ownerId
  });
  assert.equal(mintedKey.apiKey.scopeKey, scopeDcA);
  pass('18. Scoped scheduled posts publish only for Pro DC A (fail for Free TG B) & API keys persist scopeKey');

  console.log(`\nALL ${passed}/18 WORKSPACE BILLING ISOLATION CHECKS PASSED!`);
} finally {
  if (ORIGINAL_DB_BYTES) {
    fs.writeFileSync(DB_PATH, ORIGINAL_DB_BYTES);
  }
}
