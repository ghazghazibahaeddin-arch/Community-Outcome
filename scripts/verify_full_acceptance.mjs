import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  isSyntheticEmail,
  getDisplayEmail,
  formatDisplayEmail,
  isValidSocialHandle,
  formatSocialHandle,
  formatRoleLabel,
  formatPlatformIdentityStatus
} from '../lib/utils/identityDisplay.ts';
import { getDatabase, saveDatabase, dbOperations } from '../lib/db/store.ts';
import { verifyWhopWebhook, processVerifiedPaymentEvent } from '../lib/services/paymentService.ts';
import {
  getCommunitySubscription,
  trackWorkspaceMonthlyActiveMember,
  getCurrentMonthKey,
  getOwnerBillingWorkspace
} from '../lib/services/subscriptionService.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const DB_PATH = path.resolve(process.cwd(), 'data', 'community_os_db.json');

function signStandardWebhook(secret, webhookId, timestamp, body) {
  const rawPart = secret.replace(/^(whsec_|ws_)/, '');
  const key = Buffer.from(rawPart, 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${webhookId}.${timestamp}.${body}`).digest('base64');
  return `v1,${sig}`;
}

function signTelegramInitData(botToken, userObj, authDate) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(userObj));
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

async function main() {
  const dbSnapshot = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, 'utf8') : null;
  const results = [];
  const pass = (name, detail = '') => {
    results.push({ name, status: 'PASS', detail });
    console.log(`PASS: ${name}${detail ? ` (${detail})` : ''}`);
  };

  try {
    // -----------------------------------------------------------------------
    // 1. Identity Display Helpers
    // -----------------------------------------------------------------------
    assert.equal(isSyntheticEmail('tg_123456@telegram.local'), true);
    assert.equal(isSyntheticEmail('discord_98765@discord.local'), true);
    assert.equal(isSyntheticEmail('user@communityos.local'), true);
    assert.equal(isSyntheticEmail('real.person@example.com'), false);
    assert.equal(getDisplayEmail('tg_123456@telegram.local'), null);
    assert.equal(getDisplayEmail('real.person@example.com'), 'real.person@example.com');
    assert.equal(formatDisplayEmail('discord_9@discord.local', 'ar'), 'بريد إلكتروني غير مضاف');

    assert.equal(isValidSocialHandle('tg_123456'), false);
    assert.equal(isValidSocialHandle('discord_999'), false);
    assert.equal(isValidSocialHandle('123456789'), false);
    assert.equal(isValidSocialHandle('discord_user'), false);
    assert.equal(isValidSocialHandle('telegram_user'), false);
    assert.equal(isValidSocialHandle('Discord'), false);
    assert.equal(isValidSocialHandle('Telegram'), false);
    assert.equal(isValidSocialHandle('@real_builder'), true);
    assert.equal(formatSocialHandle('tg_12345'), null);
    assert.equal(formatSocialHandle('@real_builder'), '@real_builder');

    const linkedNoHandle = formatPlatformIdentityStatus('55512345', 'tg_55512345', 'ar');
    assert.equal(linkedNoHandle.linked, true);
    assert.equal(linkedNoHandle.handle, null);
    assert.equal(linkedNoHandle.label, 'متصل');

    const unlinked = formatPlatformIdentityStatus('', '', 'en');
    assert.equal(unlinked.linked, false);
    assert.equal(unlinked.label, 'Not Linked');
    assert.equal(formatRoleLabel('community_owner', 'ar'), 'مالك');
    pass('Identity Display & Role Sanitization', 'Synthetic .local emails & invalid @handles blocked');

    // -----------------------------------------------------------------------
    // 2. Seed isolated test community, owner, member, non-member
    // -----------------------------------------------------------------------
    const db = getDatabase();
    const testId = `acc_${Date.now()}`;
    const ownerId = `usr_owner_${testId}`;
    const memberId = `usr_mem_${testId}`;
    const outsiderId = `usr_out_${testId}`;
    const commId = `comm_${testId}`;
    const otherCommId = `comm_other_${testId}`;

    db.users.push(
      {
        id: ownerId,
        name: 'Test Owner',
        email: `owner.${testId}@example.com`,
        avatar: 'https://example.com/a.png',
        platformRole: 'community_owner',
        identities: {},
        passport: { displayName: 'Test Owner', biography: '', languages: ['en'], skills: [], privacy: { showBio: true, showSkills: true, showContributions: true, showOutcomes: true } },
        createdAt: new Date().toISOString()
      },
      {
        id: memberId,
        name: 'Test Member',
        email: `tg_999888777@telegram.local`,
        avatar: 'https://example.com/b.png',
        platformRole: 'member',
        identities: { telegramId: '999888777', telegramUsername: 'real_tg_mem', discordId: '444333222', discordUsername: 'real_dc_mem' },
        passport: { displayName: 'Test Member', biography: '', languages: ['en'], skills: [], privacy: { showBio: true, showSkills: true, showContributions: true, showOutcomes: true } },
        createdAt: new Date().toISOString()
      },
      {
        id: outsiderId,
        name: 'Test Outsider',
        email: `out.${testId}@example.com`,
        avatar: 'https://example.com/c.png',
        platformRole: 'member',
        identities: {},
        passport: { displayName: 'Test Outsider', biography: '', languages: ['en'], skills: [], privacy: { showBio: true, showSkills: true, showContributions: true, showOutcomes: true } },
        createdAt: new Date().toISOString()
      }
    );
    db.communities.push(
      {
        id: commId,
        name: 'Acceptance Test Hub',
        slug: `acc-hub-${testId}`,
        description: 'Temp test community',
        category: 'General',
        avatar: 'https://example.com/c.png',
        coverImage: 'https://example.com/cover.png',
        ownerId,
        rules: ['Respect'],
        discordConfig: { connected: false, status: 'not_configured' },
        telegramConfig: { connected: false, status: 'not_configured' },
        contributionCategories: [],
        createdAt: new Date().toISOString()
      },
      {
        id: otherCommId,
        name: 'Other Tenant Hub',
        slug: `other-hub-${testId}`,
        description: 'Isolation test community',
        category: 'General',
        avatar: 'https://example.com/c.png',
        coverImage: 'https://example.com/cover.png',
        ownerId: outsiderId,
        rules: ['Respect'],
        discordConfig: { connected: false, status: 'not_configured' },
        telegramConfig: { connected: false, status: 'not_configured' },
        contributionCategories: [],
        createdAt: new Date().toISOString()
      }
    );
    db.memberships.push(
      { id: `mem_owner_${testId}`, communityId: commId, userId: ownerId, role: 'community_owner', moderationStatus: 'active', joinedAt: new Date().toISOString() },
      { id: `mem_mem_${testId}`, communityId: commId, userId: memberId, role: 'member', moderationStatus: 'active', joinedAt: new Date().toISOString() }
    );
    db.requests.push({
      id: `req_${testId}`,
      communityId: commId,
      creatorId: ownerId,
      title: 'Test Request',
      description: 'Need help',
      category: 'dev',
      priority: 'medium',
      status: 'open',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    db.contributions.push({
      id: `cnt_${testId}`,
      communityId: commId,
      memberId,
      category: 'core',
      title: 'Verified Deliverable',
      description: 'Test work',
      evidenceUrl: 'https://example.com/pr',
      reviewStatus: 'verified',
      submittedAt: new Date().toISOString()
    });
    saveDatabase(db);

    // -----------------------------------------------------------------------
    // 3. Action Links Types, Expiry, Revocation, MaxUses & Access Control
    // -----------------------------------------------------------------------
    const linkTypes = [
      'hub_multipurpose',
      'link_1_ranking',
      'link_2_invite_onboarding',
      'link_3_request_intake',
      'link_4_task_evidence',
      'link_5_thanks',
      'link_6_booking',
      'link_7_review',
      'link_8_dispute',
      'link_9_poll',
      'link_10_event',
      'link_11_knowledge',
      'link_12_status'
    ];
    for (const lt of linkTypes) {
      const slug = `${lt}-${testId}`;
      db.links.push({
        id: `lnk_${lt}_${testId}`,
        communityId: commId,
        linkType: lt,
        slug,
        title: `Test ${lt}`,
        description: 'Acceptance check',
        audience: 'public',
        isRevoked: false,
        stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
        createdAt: new Date().toISOString()
      });
      const res = dbOperations.resolveActionLinkAccess(slug, null);
      assert.equal(res.allowed, true, `Link type ${lt} should resolve`);
      assert.equal(res.community.id, commId);
    }

    const expSlug = `exp-${testId}`;
    const revSlug = `rev-${testId}`;
    const maxSlug = `max-${testId}`;
    const memSlug = `mem-${testId}`;
    const roleSlug = `role-${testId}`;
    db.links.push(
      { id: `lnk_exp_${testId}`, communityId: commId, linkType: 'hub_multipurpose', slug: expSlug, title: 'Expired', description: '', audience: 'public', isRevoked: false, expiresAt: new Date(Date.now() - 60_000).toISOString(), stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 }, createdAt: new Date().toISOString() },
      { id: `lnk_rev_${testId}`, communityId: commId, linkType: 'hub_multipurpose', slug: revSlug, title: 'Revoked', description: '', audience: 'public', isRevoked: true, stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 }, createdAt: new Date().toISOString() },
      { id: `lnk_max_${testId}`, communityId: commId, linkType: 'link_3_request_intake', slug: maxSlug, title: 'Single Use', description: '', audience: 'public', isRevoked: false, maxUses: 1, stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 }, createdAt: new Date().toISOString() },
      { id: `lnk_mem_${testId}`, communityId: commId, linkType: 'link_3_request_intake', slug: memSlug, title: 'Members Only', description: '', audience: 'members_only', isRevoked: false, stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 }, createdAt: new Date().toISOString() },
      { id: `lnk_role_${testId}`, communityId: commId, linkType: 'link_7_review', slug: roleSlug, title: 'Owner Only', description: '', audience: 'role_restricted', requiredRole: 'community_owner', isRevoked: false, stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 }, createdAt: new Date().toISOString() }
    );
    saveDatabase(db);

    assert.equal(dbOperations.resolveActionLinkAccess(expSlug, null).statusCode, 410);
    assert.equal(dbOperations.resolveActionLinkAccess(revSlug, null).statusCode, 410);
    assert.ok(dbOperations.recordLinkEvent(`lnk_max_${testId}`, 'completion'));
    assert.equal(dbOperations.recordLinkEvent(`lnk_max_${testId}`, 'completion'), null);
    assert.equal(dbOperations.resolveActionLinkAccess(maxSlug, null).statusCode, 410);
    assert.equal(dbOperations.resolveActionLinkAccess(memSlug, null).statusCode, 401);
    const outsiderUser = db.users.find((u) => u.id === outsiderId);
    const memberUser = db.users.find((u) => u.id === memberId);
    const ownerUser = db.users.find((u) => u.id === ownerId);
    assert.equal(dbOperations.resolveActionLinkAccess(memSlug, outsiderUser).statusCode, 403);
    assert.equal(dbOperations.resolveActionLinkAccess(memSlug, memberUser).statusCode, 200);
    assert.equal(dbOperations.resolveActionLinkAccess(roleSlug, memberUser).statusCode, 403);
    assert.equal(dbOperations.resolveActionLinkAccess(roleSlug, ownerUser).statusCode, 200);
    pass('Action Links Matrix & Security', `${linkTypes.length} types + expiry/revoke/maxUses/RBAC`);

    // -----------------------------------------------------------------------
    // 4. Identity Challenge Sanitization
    // -----------------------------------------------------------------------
    const ch = dbOperations.createIdentityChallenge(memberId, 'telegram');
    const verBad = dbOperations.verifyIdentityChallenge(ch.code, '999888777', 'tg_999888777');
    assert.equal(verBad.success, true, `verBad failed: ${verBad.message}`);
    assert.equal(db.users.find((u) => u.id === memberId).identities.telegramUsername, undefined);
    const ch2 = dbOperations.createIdentityChallenge(memberId, 'telegram');
    const verGood = dbOperations.verifyIdentityChallenge(ch2.code, '999888777', 'real_tg_mem');
    assert.equal(verGood.success, true, `verGood failed: ${verGood.message}`);
    assert.equal(db.users.find((u) => u.id === memberId).identities.telegramUsername, 'real_tg_mem');
    pass('Identity Challenge Handle Sanitization', 'Synthetic tg_<id> stripped; real handle preserved');

    // -----------------------------------------------------------------------
    // 5. Whop Webhooks: Signature, Idempotency, Event Ordering, Cents, Zero Data Loss
    // -----------------------------------------------------------------------
    const secret = 'whsec_' + crypto.randomBytes(24).toString('base64');
    const planId = 'plan_test_pro_123';
    const env = { NODE_ENV: 'production', WHOP_WEBHOOK_SECRET: secret, WHOP_PRO_PLAN_ID: planId };
    const nowSec = Math.floor(Date.now() / 1000);
    const futureIso = new Date(Date.now() + 30 * 86400_000).toISOString();

    const makeBody = (overrides) =>
      JSON.stringify({
        action: 'payment.succeeded',
        created_at: new Date(Date.now() - 5000).toISOString(),
        data: {
          id: `sub_${testId}`,
          plan_id: planId,
          final_amount: 2900,
          currency: 'usd',
          plan: { renewal_price: 29 },
          renewal_period_end: futureIso,
          metadata: { community_id: commId, owner_user_id: ownerId },
          ...overrides.data
        },
        ...overrides
      });

    // Invalid signature
    const payBody = makeBody({});
    const badSig = verifyWhopWebhook(payBody, { 'webhook-id': 'msg_bad', 'webhook-timestamp': String(nowSec), 'webhook-signature': 'v1,aW52YWxpZA==' }, env);
    assert.equal(badSig.valid, false);
    assert.equal(badSig.statusCode, 401);

    // Stale timestamp (>5 min)
    const staleTs = String(nowSec - 600);
    const staleSig = signStandardWebhook(secret, 'msg_stale', staleTs, payBody);
    const staleRes = verifyWhopWebhook(payBody, { 'webhook-id': 'msg_stale', 'webhook-timestamp': staleTs, 'webhook-signature': staleSig }, env);
    assert.equal(staleRes.valid, false);
    assert.equal(staleRes.statusCode, 401);

    // Valid payment.succeeded (integer-cent 2900 disambiguated via plan.renewal_price 29 => $29.00)
    const payTs = String(nowSec);
    const paySig = signStandardWebhook(secret, `msg_pay_${testId}`, payTs, payBody);
    const payVer = verifyWhopWebhook(payBody, { 'webhook-id': `msg_pay_${testId}`, 'webhook-timestamp': payTs, 'webhook-signature': paySig }, env);
    assert.equal(payVer.valid, true);
    assert.equal(payVer.amountUsd, 29);
    assert.equal(payVer.paymentStatus, 'paid');
    const payProc = processVerifiedPaymentEvent(payVer);
    assert.equal(payProc.success, true);
    assert.equal(getCommunitySubscription(commId).tier, 'pro');
    assert.equal(getCommunitySubscription(commId).lastPaymentStatus, 'paid');

    // Duplicate eventId idempotency
    const dupProc = processVerifiedPaymentEvent(payVer);
    assert.equal(dupProc.duplicate, true);

    // Sub-$5 explicit cents check
    const centBody = makeBody({ data: { id: `sub_${testId}`, plan_id: planId, final_amount: 100, amount_in_cents: true, currency: 'usd', renewal_period_end: futureIso, metadata: { community_id: commId, owner_user_id: ownerId } } });
    const centSig = signStandardWebhook(secret, `msg_cent_${testId}`, payTs, centBody);
    const centVer = verifyWhopWebhook(centBody, { 'webhook-id': `msg_cent_${testId}`, 'webhook-timestamp': payTs, 'webhook-signature': centSig }, env);
    assert.equal(centVer.amountUsd, 1);

    // Delayed older membership.went_invalid must be IGNORED (out-of-order guard!)
    const olderBody = JSON.stringify({
      action: 'membership.went_invalid',
      created_at: new Date(Date.now() - 60_000).toISOString(),
      data: {
        id: `sub_${testId}`,
        plan_id: planId,
        metadata: { community_id: commId, owner_user_id: ownerId }
      }
    });
    const olderSig = signStandardWebhook(secret, `msg_old_${testId}`, payTs, olderBody);
    const olderVer = verifyWhopWebhook(olderBody, { 'webhook-id': `msg_old_${testId}`, 'webhook-timestamp': payTs, 'webhook-signature': olderSig }, env);
    assert.equal(olderVer.valid, true);
    const olderProc = processVerifiedPaymentEvent(olderVer);
    assert.equal(olderProc.ignoredOutOfOrder, true);
    assert.equal(getCommunitySubscription(commId).tier, 'pro');

    // Cancel at period end keeps Pro active until period end
    const cancelBody = JSON.stringify({
      action: 'membership.canceled',
      created_at: new Date(Date.now() - 1000).toISOString(),
      data: {
        id: `sub_${testId}`,
        plan_id: planId,
        cancel_at_period_end: true,
        renewal_period_end: futureIso,
        metadata: { community_id: commId, owner_user_id: ownerId }
      }
    });
    const cancelSig = signStandardWebhook(secret, `msg_can_${testId}`, payTs, cancelBody);
    const cancelVer = verifyWhopWebhook(cancelBody, { 'webhook-id': `msg_can_${testId}`, 'webhook-timestamp': payTs, 'webhook-signature': cancelSig }, env);
    processVerifiedPaymentEvent(cancelVer);
    assert.equal(getCommunitySubscription(commId).tier, 'pro');
    assert.equal(getCommunitySubscription(commId).cancelAtPeriodEnd, true);

    // Refund downgrades to Free with lastPaymentStatus='refunded' & ZERO data loss
    const refundBody = JSON.stringify({
      action: 'payment.refunded',
      created_at: new Date().toISOString(),
      data: {
        id: `sub_${testId}`,
        plan_id: planId,
        metadata: { community_id: commId, owner_user_id: ownerId }
      }
    });
    const refundSig = signStandardWebhook(secret, `msg_ref_${testId}`, payTs, refundBody);
    const refundVer = verifyWhopWebhook(refundBody, { 'webhook-id': `msg_ref_${testId}`, 'webhook-timestamp': payTs, 'webhook-signature': refundSig }, env);
    processVerifiedPaymentEvent(refundVer);
    assert.equal(getCommunitySubscription(commId).tier, 'free');
    assert.equal(getCommunitySubscription(commId).lastPaymentStatus, 'refunded');
    assert.ok(db.communities.some((c) => c.id === commId), 'Community preserved after downgrade');
    assert.ok(db.requests.some((r) => r.id === `req_${testId}`), 'Requests preserved after downgrade');
    assert.ok(db.contributions.some((c) => c.id === `cnt_${testId}`), 'Contributions preserved after downgrade');
    pass('Whop Webhooks, Ordering & Zero Data Loss', 'HMAC, stale ts, idempotency, out-of-order guard, cents, refund downgrade');

    // -----------------------------------------------------------------------
    // 6. MAM Deduplication & Concurrent Cap Enforcement
    // -----------------------------------------------------------------------
    const ws = getOwnerBillingWorkspace(ownerId);
    const monthKey = getCurrentMonthKey();

    // Owner exempt
    const ownMam = await trackWorkspaceMonthlyActiveMember({ ownerUserId: ownerId, communityId: commId, userId: ownerId, platform: 'web' });
    assert.equal(ownMam.allowed, true);
    assert.equal(ownMam.newlyCounted, false);

    // 1 linked user across Web + TG + DC counts ONCE
    const mWeb = await trackWorkspaceMonthlyActiveMember({ ownerUserId: ownerId, communityId: commId, userId: memberId, platform: 'web' });
    const mTg = await trackWorkspaceMonthlyActiveMember({ ownerUserId: ownerId, communityId: commId, userId: memberId, platform: 'telegram', externalUserId: '999888777' });
    const mDc = await trackWorkspaceMonthlyActiveMember({ ownerUserId: ownerId, communityId: commId, userId: memberId, platform: 'discord', externalUserId: '444333222' });
    assert.equal(mWeb.newlyCounted, true);
    assert.equal(mTg.alreadyCounted, true);
    assert.equal(mDc.alreadyCounted, true);
    assert.equal(mDc.currentCount, 1);

    // Seed 98 more unique members => total 99/100 Free cap
    for (let i = 0; i < 98; i++) {
      db.monthlyActiveMembersLedger.push({
        id: `mam_seed_${testId}_${i}`,
        workspaceId: ws.id,
        ownerUserId: ownerId,
        monthKey,
        identityKey: `user:seed_${testId}_${i}`,
        userId: `seed_${testId}_${i}`,
        platform: 'web',
        communityId: commId,
        firstSeenAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString()
      });
    }
    saveDatabase(db);

    // 5 concurrent brand-new members compete for 1 remaining Free slot
    const concurrent = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        trackWorkspaceMonthlyActiveMember({
          ownerUserId: ownerId,
          communityId: commId,
          userId: `race_${testId}_${n}`,
          platform: 'web'
        })
      )
    );
    const allowedCount = concurrent.filter((r) => r.allowed).length;
    const blockedCount = concurrent.filter((r) => !r.allowed).length;
    assert.equal(allowedCount, 1, 'Exactly 1 new member allowed at 99/100 cap');
    assert.equal(blockedCount, 4, 'Other 4 blocked cleanly at 100/100 cap');
    pass('MAM Deduplication & Concurrent Cap', 'Web+TG+DC=1; 5 concurrent at 99/100 => 1 allowed, 4 blocked');

    // -----------------------------------------------------------------------
    // 7. Telegram Mini App initData Endpoint Security Check (live read-only/reject)
    // -----------------------------------------------------------------------
    const mockToken = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
    const validInit = signTelegramInitData(mockToken, { id: 999888777, first_name: 'Builder', username: 'real_tg_mem' }, Math.floor(Date.now() / 1000));
    const miniBadRes = await fetch(`${BASE_URL}/api/auth/telegram/miniapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: validInit.replace('Builder', 'Hacker') })
    });
    assert.ok([400, 401, 403, 503].includes(miniBadRes.status), `Tampered Mini App initData must be rejected (got ${miniBadRes.status})`);

    const miniEmptyRes = await fetch(`${BASE_URL}/api/auth/telegram/miniapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: '' })
    });
    assert.ok([400, 401, 503].includes(miniEmptyRes.status), `Empty Mini App initData must be rejected (got ${miniEmptyRes.status})`);
    pass('Telegram Mini App initData Reject Check', `tampered=${miniBadRes.status}, empty=${miniEmptyRes.status}`);

    // -----------------------------------------------------------------------
    // 8. Live Read-Only HTTP Smoke Checks against local dev server
    // -----------------------------------------------------------------------
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();

    const homeRes = await fetch(`${BASE_URL}/`);
    assert.equal(homeRes.status, 200);

    const miniRes = await fetch(`${BASE_URL}/miniapp`);
    assert.equal(miniRes.status, 200);

    const loginRes = await fetch(`${BASE_URL}/auth/login`);
    assert.equal(loginRes.status, 200);

    const previewBill = await fetch(`${BASE_URL}/api/billing/subscription?communityId=comm_preview`);
    assert.equal(previewBill.status, 200);
    const previewJson = await previewBill.json();
    assert.equal(previewJson.isOwner, false);
    assert.equal(previewJson.subscription, null);
    assert.equal(previewJson.workspaceSummary, null);

    const unauthBill = await fetch(`${BASE_URL}/api/billing/subscription?communityId=comm_devforge`);
    assert.equal(unauthBill.status, 401);

    const whopGet = await fetch(`${BASE_URL}/api/webhooks/whop`);
    assert.ok([200, 405].includes(whopGet.status), `Whop GET status ${whopGet.status}`);

    const badDiscord = await fetch(`${BASE_URL}/api/discord/interactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-signature-ed25519': '00'.repeat(64),
        'x-signature-timestamp': String(Math.floor(Date.now() / 1000))
      },
      body: JSON.stringify({ type: 1 })
    });
    assert.equal(badDiscord.status, 401, 'Discord invalid Ed25519 signature must return 401');

    pass(
      'Live Read-Only HTTP Smoke Checks',
      `/health=200, /=200, /miniapp=200, /auth/login=200, /billing unauth=401, /discord bad sig=401, persistence=${healthJson?.persistenceMode || 'unknown'}`
    );

    console.log(`\nALL ${results.length}/${results.length} ACCEPTANCE SUITES PASSED`);
  } finally {
    if (dbSnapshot !== null) {
      fs.writeFileSync(DB_PATH, dbSnapshot, 'utf8');
    } else if (fs.existsSync(DB_PATH)) {
      fs.unlinkSync(DB_PATH);
    }
  }
}

main().catch((err) => {
  console.error('ACCEPTANCE TEST FAILED:', err);
  process.exit(1);
});
