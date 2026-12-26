// Comprehensive regression suite verifying Flows A-H & Sections 3-15 of the Repair Order
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DB_PATH = path.resolve('data/community_os_db.json');
const ORIGINAL_DB_BYTES = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;

const { getDatabase, saveDatabase, dbOperations } = await import('../lib/db/store.ts');
const {
  PLAN_DEFINITIONS,
  MAX_COMMUNITIES_PRO,
  MAX_COMMUNITIES_FREE,
  MAX_FREE_WORKSPACES_PER_OWNER,
  PAST_DUE_GRACE_PERIOD_DAYS,
  getCurrencyDecimals,
  formatMoney,
  formatBillingIntervalSuffix
} = await import('../lib/plans.ts');
const {
  InvalidBillingScopeError,
  parseBillingScopeKey,
  parseBillingScopeKeyStrict,
  resolveAuthoritativeConnection,
  getCommunitySubscription,
  isSubscriptionProEffective,
  applySubscriptionUpdate,
  getScopedPaymentHistory,
  cancelScopedSubscription,
  getBillingWorkspaceSummary,
  getWorkspaceConnectionPauseState
} = await import('../lib/services/subscriptionService.ts');
const { verifyWhopWebhook, processVerifiedPaymentEvent } = await import('../lib/services/paymentService.ts');
const {
  grantCredits,
  reserveCredits,
  commitCreditReservation,
  refundCreditReservation,
  tryGrantReferralBoost,
  getCreditWalletSummary
} = await import('../lib/services/personalEconomyService.ts');

const TEST_SECRET = 'whsec_' + Buffer.from('repair_order_test_secret_32bytes!').toString('base64');
const TEST_ENV = {
  NODE_ENV: 'test',
  WHOP_WEBHOOK_SECRET: TEST_SECRET,
  WHOP_PRO_PLAN_ID: 'plan_EnLTk9EEABS5m',
  APP_URL: 'https://community-outcome.test'
};

function signWhopStd(bodyObj, webhookId, tsSec = Math.floor(Date.now() / 1000)) {
  const rawBody = JSON.stringify(bodyObj);
  const keyBuf = Buffer.from(TEST_SECRET.replace(/^whsec_/, ''), 'base64');
  const sigB64 = crypto.createHmac('sha256', keyBuf).update(`${webhookId}.${tsSec}.${rawBody}`).digest('base64');
  return {
    rawBody,
    headers: {
      'webhook-id': webhookId,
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
  const db = getDatabase();
  const nowIso = new Date().toISOString();

  // Seed isolated test owners, communities, and connections
  const ownerA = 'usr_repair_owner_a';
  const ownerB = 'usr_repair_owner_b';
  const commA1 = 'comm_repair_a1';
  const commA2 = 'comm_repair_a2';
  const commB1 = 'comm_repair_b1';
  const sharedTgId = '-100999000111';
  const tgA2 = '-100999000222';
  const dcA1 = '999000111222333';

  for (const [id, email] of [
    [ownerA, 'repair_a@test.local'],
    [ownerB, 'repair_b@test.local']
  ]) {
    if (!db.users.some((u) => u.id === id)) {
      db.users.push({
        id,
        name: id,
        email,
        avatar: '',
        bio: '',
        platformRole: 'community_owner',
        createdAt: nowIso
      });
    }
  }

  db.communities = db.communities.filter((c) => ![commA1, commA2, commB1].includes(c.id));
  db.communities.push(
    {
      id: commA1,
      name: 'Repair A1',
      slug: 'repair-a1',
      description: 'Test A1',
      ownerId: ownerA,
      category: 'tech',
      language: 'en',
      visibility: 'public',
      createdAt: nowIso,
      telegramConfig: { connected: true, groupId: sharedTgId, groupTitle: 'TG Shared' },
      connectedTelegramGroups: [{ groupId: sharedTgId, groupTitle: 'TG Shared', status: 'connected', connectedAt: nowIso }],
      discordConfig: { connected: true, serverId: dcA1, serverName: 'DC A1' },
      connectedDiscordServers: [{ serverId: dcA1, serverName: 'DC A1', status: 'connected', connectedAt: nowIso }]
    },
    {
      id: commA2,
      name: 'Repair A2',
      slug: 'repair-a2',
      description: 'Test A2',
      ownerId: ownerA,
      category: 'tech',
      language: 'en',
      visibility: 'public',
      createdAt: nowIso,
      telegramConfig: { connected: true, groupId: tgA2, groupTitle: 'TG A2' },
      connectedTelegramGroups: [{ groupId: tgA2, groupTitle: 'TG A2', status: 'connected', connectedAt: nowIso }]
    },
    {
      id: commB1,
      name: 'Repair B1',
      slug: 'repair-b1',
      description: 'Test B1',
      ownerId: ownerB,
      category: 'tech',
      language: 'en',
      visibility: 'public',
      createdAt: nowIso,
      telegramConfig: { connected: true, groupId: sharedTgId, groupTitle: 'TG B1 Same Ext' }
    }
  );
  saveDatabase(db);

  // 1. Plan & currency invariants
  assert.equal(MAX_COMMUNITIES_PRO, 1);
  assert.equal(MAX_COMMUNITIES_FREE, 1);
  assert.equal(MAX_FREE_WORKSPACES_PER_OWNER, 1);
  assert.equal(PLAN_DEFINITIONS.pro.maxCommunities, 1);
  assert.equal(PLAN_DEFINITIONS.free.priceSource, 'fixed_free');
  assert.equal(getCurrencyDecimals('JPY'), 0);
  assert.equal(getCurrencyDecimals('KWD'), 3);
  assert.equal(getCurrencyDecimals('USD'), 2);
  assert.equal(formatMoney(1500, 'JPY'), '¥1,500');
  assert.equal(formatBillingIntervalSuffix('one_time', 'one_time'), ' one-time');
  assert.equal(formatBillingIntervalSuffix('renewal', 'year'), '/yr');
  pass('Plan single-workspace caps, currency decimals, and one-time formatting invariants hold');

  // 2. Strict scopeKey parsing
  assert.equal(parseBillingScopeKeyStrict(commA1, `community:${commB1}`).ok, false);
  assert.equal(parseBillingScopeKeyStrict(commA1, 'discord:bad id').ok, false);
  assert.equal(parseBillingScopeKeyStrict(commA1, 'slack:12345').ok, false);
  assert.equal(parseBillingScopeKeyStrict(commA1, `discord:${dcA1}`).ok, true);
  assert.throws(() => parseBillingScopeKey(commA1, `community:${commB1}`), InvalidBillingScopeError);
  pass('Strict scopeKey parser rejects malformed/mismatched keys and never silently coerces');

  // 3. Cross-tenant subscription & payment history isolation (identical external scopeKey across two communities)
  applySubscriptionUpdate({
    communityId: commA1,
    scopeKey: `telegram:${sharedTgId}`,
    ownerUserId: ownerA,
    provider: 'whop',
    tier: 'pro',
    status: 'active',
    providerSubscriptionId: 'mem_repair_a1',
    amountUsd: 19,
    paidAmountMinorUnits: 1900,
    paidCurrency: 'USD',
    currency: 'USD',
    eventTimestamp: nowIso,
    paymentStatus: 'paid'
  });
  const subA1 = getCommunitySubscription(commA1, `telegram:${sharedTgId}`);
  const subB1 = getCommunitySubscription(commB1, `telegram:${sharedTgId}`);
  assert.equal(isSubscriptionProEffective(subA1), true);
  assert.equal(isSubscriptionProEffective(subB1), false, 'Sibling community with same external scope must stay Free');
  db.webhookEvents = (db.webhookEvents || []).filter((e) => !String(e.eventId).startsWith('evt_iso_'));
  db.webhookEvents.push(
    {
      id: 'ev_iso_1',
      provider: 'whop',
      eventId: 'evt_iso_1',
      eventType: 'payment.succeeded',
      communityId: commA1,
      scopeKey: `telegram:${sharedTgId}`,
      amountUsd: 19,
      amountMinorUnits: 1900,
      currency: 'USD',
      paymentStatus: 'paid',
      processed: true,
      receivedAt: nowIso,
      payload: {}
    },
    {
      id: 'ev_iso_2',
      provider: 'whop',
      eventId: 'evt_iso_2',
      eventType: 'payment.succeeded',
      communityId: commB1,
      scopeKey: `telegram:${sharedTgId}`,
      amountUsd: 99,
      amountMinorUnits: 9900,
      currency: 'USD',
      paymentStatus: 'paid',
      processed: true,
      receivedAt: nowIso,
      payload: {}
    }
  );
  saveDatabase(db);
  const histA1 = getScopedPaymentHistory(commA1, `telegram:${sharedTgId}`);
  const histB1 = getScopedPaymentHistory(commB1, `telegram:${sharedTgId}`);
  assert.equal(histA1.length, 1);
  assert.equal(histA1[0].amountMinorUnits, 1900);
  assert.equal(histB1.length, 1);
  assert.equal(histB1[0].amountMinorUnits, 9900);
  pass('Cross-tenant subscription & payment history are strictly isolated by (communityId, scopeKey)');

  // 4. Unified connection resolver across communityConnections, arrays, and legacy config
  db.communityConnections = (db.communityConnections || []).filter((c) => c.communityId !== commA2);
  db.communityConnections.push({
    id: 'cc_repair_disc',
    communityId: commA2,
    platform: 'discord',
    externalChatId: '777888999',
    externalChatName: 'Disconnected DC',
    connectionStatus: 'disconnected',
    botInstalled: false,
    permissionsVerified: false,
    connectedAt: nowIso
  });
  saveDatabase(db);
  const rConn1 = resolveAuthoritativeConnection(dbOperations.getCommunityById(commA2), 'discord', '777888999');
  assert.equal(rConn1.belongsToCommunity, true);
  assert.equal(rConn1.isConnected, false);
  const rConn2 = resolveAuthoritativeConnection(dbOperations.getCommunityById(commA1), 'discord', '000000');
  assert.equal(rConn2.belongsToCommunity, false);
  pass('resolveAuthoritativeConnection unifies all 3 connection sources and checks connectionStatus');

  // 5. Real active connection cap enforcement (1 Free slot + 1 slot per active Pro connection)
  const capFail = dbOperations.setWorkspaceActiveConnections(ownerA, {
    activeTelegramGroupIds: [tgA2], // non-Pro #1
    activeDiscordServerIds: [dcA1] // non-Pro #2 -> must fail!
  });
  assert.equal(capFail.success, false, 'Selecting 2 non-Pro connections must be rejected');
  const capOk = dbOperations.setWorkspaceActiveConnections(ownerA, {
    activeTelegramGroupIds: [sharedTgId, tgA2], // sharedTgId is Pro (own slot), tgA2 is Free (1 Free slot)
    activeDiscordServerIds: [] // dcA1 paused
  });
  assert.equal(capOk.success, true);
  const pauseState = getWorkspaceConnectionPauseState(ownerA);
  assert.equal(pauseState.pausedDiscordServerIds.includes(dcA1), true);
  assert.equal(pauseState.pausedTelegramGroupIds.includes(tgA2), false);
  const wsSummary = getBillingWorkspaceSummary(ownerA, { communityId: commA1, scopeKey: `telegram:${sharedTgId}` });
  assert.equal(wsSummary.telegramGroupsLimit, 2, '1 Free + 1 Pro TG slot = 2');
  pass('setWorkspaceActiveConnections enforces real 1-Free + N-Pro caps and pauses omitted connections without deletion');

  // 6. Webhook HMAC security: reject tampered webhook-id and reject legacy hex when webhook-id present
  const validEvtBody = {
    action: 'payment.succeeded',
    data: {
      id: 'pay_tamper_1',
      plan_id: 'plan_EnLTk9EEABS5m',
      metadata: { community_id: commA2, scope_key: `telegram:${tgA2}`, owner_user_id: ownerA }
    }
  };
  const signed = signWhopStd(validEvtBody, 'wh_orig_id');
  const tamperedRes = verifyWhopWebhook(
    signed.rawBody,
    { ...signed.headers, 'webhook-id': 'wh_forged_id' },
    TEST_ENV
  );
  assert.equal(tamperedRes.valid, false);
  assert.equal(tamperedRes.statusCode, 401);

  const tsSec = Math.floor(Date.now() / 1000);
  const keyBuf = Buffer.from(TEST_SECRET.replace(/^whsec_/, ''), 'base64');
  const legacyHex = crypto.createHmac('sha256', keyBuf).update(`${tsSec}.${signed.rawBody}`).digest('hex');
  const downgradeRes = verifyWhopWebhook(
    signed.rawBody,
    {
      'webhook-id': 'wh_downgrade_id',
      'webhook-timestamp': String(tsSec),
      'webhook-signature': `sha256=${legacyHex}`
    },
    TEST_ENV
  );
  assert.equal(downgradeRes.valid, false, 'Legacy hex signature must not bypass webhook-id binding');
  const legacyDefaultDenied = verifyWhopWebhook(
    signed.rawBody,
    {
      'webhook-timestamp': String(tsSec),
      'webhook-signature': `sha256=${legacyHex}`
    },
    TEST_ENV
  );
  assert.equal(legacyDefaultDenied.valid, false, 'Legacy hex signature without webhook-id must be denied by default');
  const legacyOptInAllowed = verifyWhopWebhook(
    signed.rawBody,
    {
      'webhook-timestamp': String(tsSec),
      'webhook-signature': `sha256=${legacyHex}`
    },
    { ...TEST_ENV, WHOP_ALLOW_LEGACY_WEBHOOK_SIGNATURE: 'true' }
  );
  assert.equal(legacyOptInAllowed.valid, true, 'Legacy hex signature works only when WHOP_ALLOW_LEGACY_WEBHOOK_SIGNATURE=true');
  pass('Webhook verification strictly binds webhook-id, blocks downgrade fallback, and gates legacy sha256= behind explicit flag');

  // 7. Ambiguous pending checkout detection & exact single checkout completion
  db.pendingCheckouts = (db.pendingCheckouts || []).filter((p) => ![commA1, commA2].includes(p.communityId));
  db.pendingCheckouts.push(
    {
      id: 'chk_amb_1',
      userId: ownerA,
      ownerUserId: ownerA,
      communityId: commA2,
      scopeKey: `telegram:${tgA2}`,
      planId: 'plan_EnLTk9EEABS5m',
      status: 'pending',
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    },
    {
      id: 'chk_amb_2',
      userId: ownerA,
      ownerUserId: ownerA,
      communityId: commA2,
      scopeKey: `telegram:${tgA2}`,
      planId: 'plan_EnLTk9EEABS5m',
      status: 'pending',
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    }
  );
  saveDatabase(db);
  const ambWebhook = signWhopStd(
    {
      action: 'payment.succeeded',
      data: {
        id: 'pay_amb_1',
        plan_id: 'plan_EnLTk9EEABS5m',
        user: { email: 'repair_a@test.local' }
      }
    },
    'wh_amb_409'
  );
  const ambVerify = verifyWhopWebhook(ambWebhook.rawBody, ambWebhook.headers, TEST_ENV);
  assert.equal(ambVerify.valid, false);
  assert.equal(ambVerify.statusCode, 409, 'Ambiguous pending checkouts must return 409');

  // createPendingCheckout supersedes prior pending checkouts for the same exact scope
  const createdChk = dbOperations.createPendingCheckout({
    userId: ownerA,
    ownerUserId: ownerA,
    communityId: commA2,
    scopeKey: `telegram:${tgA2}`,
    planId: 'plan_EnLTk9EEABS5m',
    provider: 'whop',
    checkoutUrl: 'https://whop.com/checkout/test'
  });
  const ambAfter = db.pendingCheckouts.filter((p) => p.id === 'chk_amb_1' || p.id === 'chk_amb_2');
  assert.ok(ambAfter.every((p) => p.status === 'invalidated'), 'Prior pending checkouts must be invalidated');
  assert.equal(createdChk.status, 'pending');
  pass('Ambiguous pending checkouts return 409 and new checkout creation supersedes stale duplicates');

  // 8. Separated provider IDs, exact minor-unit parsing (no >=500 heuristic), non-USD isolation, no fabricated periodEnd
  const eurEvt = signWhopStd(
    {
      action: 'payment.succeeded',
      data: {
        id: 'pay_eur_900',
        membership_id: 'mem_eur_900',
        amount_paid: 600,
        currency: 'EUR',
        plan_id: 'plan_EnLTk9EEABS5m',
        metadata: { community_id: commA2, scope_key: `telegram:${tgA2}`, owner_user_id: ownerA, checkout_id: createdChk.id }
      }
    },
    'wh_eur_900'
  );
  const eurVerify = verifyWhopWebhook(eurEvt.rawBody, eurEvt.headers, TEST_ENV);
  assert.equal(eurVerify.valid, true);
  assert.equal(eurVerify.providerPaymentId, 'pay_eur_900');
  assert.equal(eurVerify.providerSubscriptionId, 'mem_eur_900');
  assert.equal(eurVerify.currency, 'EUR');
  assert.equal(eurVerify.amountUsd, undefined, 'EUR payment must NEVER populate amountUsd');
  assert.equal(eurVerify.amountMinorUnits, 60000, 'Integer 600 without cents flag must NOT be guessed as 6.00');
  assert.equal(eurVerify.periodEnd, undefined, 'Omitted periodEnd must NEVER be fabricated as +31 days');
  const eurProc = processVerifiedPaymentEvent(eurVerify);
  assert.equal(eurProc.success, true);
  const subA2After = getCommunitySubscription(commA2, `telegram:${tgA2}`);
  assert.equal(subA2After.currentPeriodEnd || undefined, undefined, 'Subscription must preserve empty/undefined periodEnd when provider omits it');
  assert.equal(subA2After.paidAmountMinorUnits, 60000);
  assert.equal(subA2After.paidCurrency, 'EUR');
  pass('Separated provider IDs, non-USD minor units, no >=500 heuristic, and no fabricated periodEnd verified');

  // 9. Explicit past_due grace period bounds & stale refund protection
  const olderPayMs = Date.now() - 10_000;
  const newerPayMs = Date.now() - 1_000;
  applySubscriptionUpdate({
    communityId: commA2,
    scopeKey: `telegram:${tgA2}`,
    ownerUserId: ownerA,
    provider: 'whop',
    tier: 'pro',
    status: 'active',
    providerSubscriptionId: 'mem_eur_900',
    providerPaymentId: 'pay_newer_2',
    eventTimestamp: new Date(newerPayMs).toISOString(),
    paymentStatus: 'paid'
  });
  const staleRefund = processVerifiedPaymentEvent({
    valid: true,
    provider: 'whop',
    eventType: 'payment.refunded',
    eventId: 'wh_stale_refund_1',
    communityId: commA2,
    scopeKey: `telegram:${tgA2}`,
    ownerUserId: ownerA,
    providerPaymentId: 'pay_older_1',
    eventTimestamp: new Date(olderPayMs).toISOString(),
    paymentStatus: 'refunded',
    tier: 'free',
    status: 'canceled'
  });
  assert.equal(staleRefund.ignoredOutOfOrder, true);
  assert.equal(isSubscriptionProEffective(getCommunitySubscription(commA2, `telegram:${tgA2}`)), true);

  const pastDueProc = processVerifiedPaymentEvent({
    valid: true,
    provider: 'whop',
    eventType: 'payment.failed',
    eventId: 'wh_past_due_1',
    communityId: commA2,
    scopeKey: `telegram:${tgA2}`,
    ownerUserId: ownerA,
    providerSubscriptionId: 'mem_eur_900',
    eventTimestamp: new Date().toISOString(),
    paymentStatus: 'failed',
    tier: 'free',
    status: 'past_due'
  });
  assert.equal(pastDueProc.success, true);
  const pdSub = getCommunitySubscription(commA2, `telegram:${tgA2}`);
  assert.equal(pdSub.status, 'past_due');
  assert.ok(pdSub.gracePeriodEnd, 'past_due active Pro must set explicit gracePeriodEnd');
  assert.equal(isSubscriptionProEffective(pdSub), true, 'Inside grace period stays Pro');
  const expiredGraceDate = new Date(Date.now() + (PAST_DUE_GRACE_PERIOD_DAYS + 2) * 86400_000);
  assert.equal(isSubscriptionProEffective(pdSub, expiredGraceDate), false, 'After gracePeriodEnd loses Pro');
  pass('Stale refund guard and bounded past_due grace period verified');

  // 10. Safe cancellation without WHOP_COMPANY_API_KEY
  const cancelRes = await cancelScopedSubscription({
    communityId: commA2,
    scopeKey: `telegram:${tgA2}`,
    ownerUserId: ownerA,
    explicitEnv: { ...TEST_ENV, WHOP_COMPANY_API_KEY: '' }
  });
  assert.equal(cancelRes.success, false);
  assert.equal(cancelRes.cancelOutcome, 'no_api_key_pending_reconciliation');
  assert.equal(cancelRes.whopCanceledRemotely, false);
  assert.ok(cancelRes.subscription.cancelRequestedAt);
  pass('cancelScopedSubscription fails honestly without API key instead of claiming remote cancellation');

  // 11. moveConnectionToCommunity ownership + active Pro detach guard
  const wrongOwnerMove = dbOperations.moveConnectionToCommunity(ownerB, {
    platform: 'telegram',
    externalId: sharedTgId,
    targetCommunityId: commB1
  });
  assert.equal(wrongOwnerMove.success, false, 'ownerB cannot move connection linked to ownerA');
  const crossOwnerBlockedForA = dbOperations.moveConnectionToCommunity(ownerA, {
    platform: 'telegram',
    externalId: sharedTgId,
    targetCommunityId: commA2,
    allowPaidSubscriptionDetach: true
  });
  assert.equal(crossOwnerBlockedForA.success, false, 'ownerA cannot steal/move connection also linked to ownerB');

  // Now isolate sharedTgId under ownerA only to test active-Pro detach cleanly
  const commB1Obj = db.communities.find((c) => c.id === commB1);
  if (commB1Obj && commB1Obj.telegramConfig) commB1Obj.telegramConfig.groupId = '-100999000888';
  saveDatabase(db);

  const proMoveBlocked = dbOperations.moveConnectionToCommunity(ownerA, {
    platform: 'telegram',
    externalId: sharedTgId,
    targetCommunityId: commA2
  });
  assert.equal(proMoveBlocked.success, false, 'Moving active Pro connection without explicit detach must fail');
  const proMoveDetached = dbOperations.moveConnectionToCommunity(ownerA, {
    platform: 'telegram',
    externalId: sharedTgId,
    targetCommunityId: commA2,
    allowPaidSubscriptionDetach: true
  });
  assert.equal(proMoveDetached.success, true, proMoveDetached.error || 'Detached move should succeed');
  assert.equal(
    getCommunitySubscription(commA1, `telegram:${sharedTgId}`).status,
    'suspended',
    'Detached source Pro subscription must be suspended rather than silently moved'
  );
  pass('moveConnectionToCommunity enforces cross-owner isolation and suspends detached paid Pro subscription cleanly');

  // 12. Personal credits idempotency binding & state transition guards
  const creditUser = 'usr_repair_credit';
  db.users.push({
    id: creditUser,
    name: 'Credit Tester',
    email: 'credit_tester@test.local',
    avatar: '',
    bio: '',
    platformRole: 'user',
    createdAt: nowIso
  });
  saveDatabase(db);
  const g1 = grantCredits({
    userId: creditUser,
    amount: 50,
    source: 'test_grant',
    relatedAction: 'Initial seed',
    idempotencyKey: 'idem_grant_1'
  });
  assert.equal(g1.ok, true);
  const gConflictAmt = grantCredits({
    userId: creditUser,
    amount: 99,
    source: 'test_grant',
    relatedAction: 'Initial seed',
    idempotencyKey: 'idem_grant_1'
  });
  assert.equal(gConflictAmt.ok, false);
  assert.equal(gConflictAmt.code, 'idempotency_conflict');
  const gConflictUser = grantCredits({
    userId: ownerA,
    amount: 50,
    source: 'test_grant',
    relatedAction: 'Initial seed',
    idempotencyKey: 'idem_grant_1'
  });
  assert.equal(gConflictUser.ok, false);
  assert.equal(gConflictUser.code, 'idempotency_conflict');

  const r1 = reserveCredits({
    userId: creditUser,
    cost: 10,
    source: 'test_op',
    relatedAction: 'op_1',
    idempotencyKey: 'idem_res_1'
  });
  assert.equal(r1.ok, true);
  assert.equal(refundCreditReservation(g1.transaction.id, 'bad_grant_refund'), null, 'Grant rows must not be refundable');
  const ref1 = refundCreditReservation(r1.reservation.id, 'test_abort');
  assert.ok(ref1);
  assert.equal(commitCreditReservation(r1.reservation.id), null, 'Refunded reservation must NOT commit');
  assert.equal(getCreditWalletSummary(creditUser).totalBalance, 50, 'Balance must return accurately to 50');
  pass('Credits idempotency binding and commit/refund transition guards verified');

  // 13. Referral boost rollback on credit grant conflict
  if (!db.qualifiedReferrals) db.qualifiedReferrals = [];
  const fixedNow = new Date('2026-12-25T12:00:00Z');
  const expectedCycleId = `rcycle_${creditUser}_${Math.floor(fixedNow.getTime() / 1000)}`;
  db.qualifiedReferrals = db.qualifiedReferrals.filter((r) => r.referrerUserId !== creditUser);
  for (let i = 1; i <= 5; i++) {
    db.qualifiedReferrals.push({
      id: `qref_repair_${i}`,
      referrerUserId: creditUser,
      referredUserId: `usr_ref_${i}`,
      status: 'qualified',
      identityVerified: true,
      onboardingCompleted: true,
      meaningfulActionCompleted: true,
      createdAt: fixedNow.toISOString(),
      updatedAt: fixedNow.toISOString()
    });
  }
  // Pre-seed conflicting idempotency key to force grantCredits failure
  db.creditTransactions.push({
    id: 'ctx_conflict_seed',
    userId: ownerA,
    amount: 1,
    type: 'grant',
    status: 'granted',
    source: 'other',
    idempotencyKey: `referral_boost_credits:${expectedCycleId}`,
    createdAt: fixedNow.toISOString(),
    updatedAt: fixedNow.toISOString()
  });
  saveDatabase(db);
  const boostFail = tryGrantReferralBoost(creditUser, fixedNow);
  assert.equal(boostFail.granted, false);
  assert.ok(String(boostFail.reason).startsWith('credit_grant_failed:'));
  assert.equal(
    db.qualifiedReferrals.filter((r) => r.referrerUserId === creditUser && !r.rewardCycleId).length,
    5,
    'Referrals must remain unconsumed when credit grant fails'
  );
  assert.equal(
    (db.personalBoosts || []).some((b) => b.rewardCycleId === expectedCycleId),
    false,
    'Boost must NOT be created when credit grant fails'
  );
  pass('tryGrantReferralBoost fails closed without consuming referrals or granting boost on credit error');

  // 14. Static code & migration contract assertions
  const migSql = fs.readFileSync(
    path.resolve('supabase/migrations/20261225_canonical_billing_mam_credits_repair.sql'),
    'utf8'
  );
  assert.ok(migSql.includes("COALESCE(scope_key"), 'Migration RPC must scope by scope_key');
  assert.ok(migSql.includes("'entry_id', v_entry_id"), 'Migration RPC must return entry_id');
  assert.ok(migSql.includes("'invalidated'"), 'Migration must allow invalidated checkout status');
  assert.ok(migSql.includes('grant_personal_credits_atomic'), 'Migration must define grant_personal_credits_atomic');
  assert.ok(migSql.includes('check_and_record_personal_usage_atomic'), 'Migration must define usage RPC');
  assert.ok(migSql.includes('FROM PUBLIC, anon, authenticated'), 'Migration must revoke public/anon/authenticated');

  const tgEntry = fs.readFileSync(path.resolve('app/api/auth/telegram/entry/route.ts'), 'utf8');
  assert.ok(tgEntry.includes('scopeKey: `telegram:${ticket.externalChatId}`'));
  const dcCb = fs.readFileSync(path.resolve('app/api/discord/callback/route.ts'), 'utf8');
  assert.ok(!dcCb.includes('ownerMamCache'));
  assert.ok(dcCb.includes('scopeMamCache'));
  const supaTs = fs.readFileSync(path.resolve('lib/db/supabase.ts'), 'utf8');
  assert.ok(supaTs.includes('SCOPED_RPC_MISSING'));
  const pricingUi = fs.readFileSync(path.resolve('components/PricingPlansSection.tsx'), 'utf8');
  assert.ok(!pricingUi.includes('.catch(() => {})'));
  assert.ok(pricingUi.includes('AbortController'));
  assert.ok(pricingUi.includes("label: isRtl ? 'غير معروف' : 'Unknown'"));
  assert.ok(pricingUi.includes('cancelOutcome'));
  pass('Forward-only SQL migration, TG/DC scopeKey propagation, Supabase fail-closed RPC, and Pricing UI contracts verified');

  console.log(`\nALL ${passed}/${passed} REPAIR ORDER CHECKS PASSED.`);
} finally {
  if (ORIGINAL_DB_BYTES !== null) {
    fs.writeFileSync(DB_PATH, ORIGINAL_DB_BYTES);
  } else if (fs.existsSync(DB_PATH)) {
    fs.unlinkSync(DB_PATH);
  }
}
