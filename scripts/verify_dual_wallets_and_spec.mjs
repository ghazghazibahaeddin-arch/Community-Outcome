// End-to-end verification for Dual Wallets, One-Time Trials, Cumulative Recurring Referrals,
// Share-Link Slots, Pro Studio Trial/Ops, Promo Post Campaign, and Legacy Billing Isolation.
import { getDatabase } from '../lib/db/store.ts';
import { getPlanCatalog, PLAN_DEFINITIONS } from '../lib/plans.ts';
import { getCreditWalletSummary } from '../lib/services/personalEconomyService.ts';
import {
  CREDIT_PACK_CATALOG,
  WORKSPACE_CREDIT_OPERATIONS,
  activateWorkspaceProStudioTrial,
  claimPersonalTrialCredits,
  claimWorkspaceTrialCredits,
  computeScopedWalletSummary,
  getActiveWorkspaceProTrial,
  getPersonalShareLinkSlotSummary,
  getScopedRecurringReferralSummary,
  getWorkspaceEconomySnapshot,
  grantScopedCredits,
  purchaseExtraShareLinkSlots,
  recordScopedQualifiedReferral,
  runWorkspaceCreditOperation,
  spendScopedCredits,
  submitPromoPostClaim,
  verifyPromoPostClaim,
  withWalletLock
} from '../lib/services/walletAndTrialsService.ts';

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

const s = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const db = getDatabase();
const now = new Date('2026-12-29T12:00:00.000Z');

const ownerId = `usr_dual_owner_${s}`;
const memberId = `usr_dual_mem_${s}`;
const adminId = `usr_dual_admin_${s}`;
const tgGroupA = `comm_tg_a_${s}`;
const tgGroupB = `comm_tg_b_${s}`;
const dcServerA = `comm_dc_a_${s}`;
const dcServerB = `comm_dc_b_${s}`;

const mkUser = (id, email, name, platformRole = 'member') => ({
  id,
  name,
  email,
  handle: id,
  platformRole,
  skills: [],
  interests: [],
  bio: '',
  createdAt: now.toISOString(),
  privacy: {
    showBio: true,
    showSkills: true,
    showVerifiedOnly: false,
    allowDiscovery: true,
    allowCrossCommunitySharing: true,
    shareableRecordIds: [],
    showRecap: false
  }
});

const mkComm = (id, name, owner, platform) => ({
  id,
  name,
  slug: id,
  description: '',
  ownerId: owner,
  platform,
  visibility: 'public',
  createdAt: now.toISOString()
});

db.users.push(
  mkUser(ownerId, `owner_${s}@test.local`, 'Owner Multi', 'community_owner'),
  mkUser(memberId, `mem_${s}@test.local`, 'Member Only', 'member'),
  mkUser(adminId, `admin_${s}@test.local`, 'Platform Admin', 'platform_admin')
);
db.communities.push(
  mkComm(tgGroupA, 'TG Group A', ownerId, 'telegram'),
  mkComm(tgGroupB, 'TG Group B', ownerId, 'telegram'),
  mkComm(dcServerA, 'DC Server A', ownerId, 'discord'),
  mkComm(dcServerB, 'DC Server B', ownerId, 'discord')
);
db.memberships.push(
  {
    id: `m_mem_tga_${s}`,
    communityId: tgGroupA,
    userId: memberId,
    role: 'member',
    status: 'verified',
    joinedAt: now.toISOString()
  }
);

// 1. Pricing Honesty & Catalog Separation
const catalog = getPlanCatalog({});
assert(catalog.telegram_pro.amount === null && catalog.telegram_pro.priceSource === 'unavailable', 'Telegram Pro catalog leaves unverified price null/unavailable');
assert(catalog.discord_pro.amount === null && catalog.discord_pro.priceSource === 'unavailable', 'Discord Pro catalog leaves unverified price null/unavailable');
assert(PLAN_DEFINITIONS.pro.priceSource === 'fallback_unverified', 'Static $15 fallback is explicitly marked fallback_unverified');
assert(CREDIT_PACK_CATALOG.length === 3 && CREDIT_PACK_CATALOG.every((p) => p.billingType === 'one_time'), 'Credit packs catalog defines 3 one-time packs separately from Whop subscriptions');

// 2. First-Time Trials (20 Personal / 50 Workspace) + Strict Once-Only Enforcement
const pt1 = claimPersonalTrialCredits(ownerId, now);
assert(pt1.ok && pt1.creditsGranted === 20 && pt1.wallet.buckets.trial === 20, 'Personal trial grants 20 Trial Credits (14d)');
const pt2 = claimPersonalTrialCredits(ownerId, now);
assert(!pt2.ok && pt2.status === 409, 'Personal trial cannot be claimed twice on same account');

const wtForbidden = claimWorkspaceTrialCredits(memberId, tgGroupA, now);
assert(!wtForbidden.ok && wtForbidden.status === 403, 'Non-owner member cannot claim Workspace Trial (403)');

const wtA = claimWorkspaceTrialCredits(ownerId, tgGroupA, now);
assert(wtA.ok && wtA.creditsGranted === 50 && wtA.wallet.buckets.trial === 50, 'Workspace TG Group A receives independent 50 Trial Credits');
const wtADup = claimWorkspaceTrialCredits(ownerId, tgGroupA, now);
assert(!wtADup.ok && wtADup.status === 409, 'Workspace Trial cannot repeat for same workspaceId');
const wtB = claimWorkspaceTrialCredits(ownerId, tgGroupB, now);
assert(wtB.ok && wtB.wallet.totalBalance === 50, 'Workspace TG Group B receives its own separate 50 Trial Credits');

// 3. Strict Wallet Isolation: Personal Wallet vs Workspace A vs Workspace B
const personalLegacy = getCreditWalletSummary(ownerId, now);
const personalV2 = computeScopedWalletSummary('personal', ownerId, now);
const wsAWallet = computeScopedWalletSummary('workspace', tgGroupA, now);
const wsBWallet = computeScopedWalletSummary('workspace', tgGroupB, now);
const wsDcAWallet = computeScopedWalletSummary('workspace', dcServerA, now);
assert(personalLegacy.totalBalance === 20, 'Workspace credits NEVER leak into legacy Personal Wallet summary');
assert(personalV2.totalBalance === 20 && wsAWallet.totalBalance === 50 && wsBWallet.totalBalance === 50 && wsDcAWallet.totalBalance === 0, 'All 4 wallets (Personal, TG A, TG B, DC A) stay strictly isolated');

const crossSpendFail = runWorkspaceCreditOperation(ownerId, dcServerA, 'scheduled_announcement', { now });
assert(!crossSpendFail.ok && crossSpendFail.status === 402, 'DC Server A (0 balance) CANNOT spend Personal (20) or TG A (50) credits');

const personalBadBind = grantScopedCredits({
  walletScope: 'personal',
  userId: ownerId,
  workspaceId: tgGroupA,
  amount: 5,
  creditCategory: 'purchased',
  source: 'purchased_pack',
  idempotencyKey: `bad_bind_${s}`,
  now
});
assert(!personalBadBind.ok && personalBadBind.code === 'wallet_isolation_violation', 'Personal credit grant bound to a workspaceId is rejected');

// 4. Share-Link Slots (5 Free + +5 for 10 Credits / 30d)
const slotsBefore = getPersonalShareLinkSlotSummary(ownerId, now);
assert(slotsBefore.baseSlots === 5 && slotsBefore.totalSlots === 5 && slotsBefore.viewsUnlimitedFree === true, 'Base personal share-link slots = 5 and views are unlimited free');
const buySlots = purchaseExtraShareLinkSlots(ownerId, { idempotencyKey: `slots_buy_${s}`, now });
assert(buySlots.ok && buySlots.slots.totalSlots === 10 && buySlots.wallet.totalBalance === 10, 'Buying +5 share-link slots deducts 10 Personal Credits -> 10 total slots, 10 credits left');
const buySlotsDup = purchaseExtraShareLinkSlots(ownerId, { idempotencyKey: `slots_buy_${s}`, now });
assert(buySlotsDup.ok && buySlotsDup.duplicate && buySlotsDup.wallet.totalBalance === 10, 'Duplicate slot purchase idempotencyKey does NOT double-charge');

// 5. Cumulative Recurring Referral Rewards (5 -> 100 Credits, 90d validity, NO cooldown, overflow kept!)
const makeFriend = (idx) => {
  const fId = `usr_ref_f${idx}_${s}`;
  db.users.push(mkUser(fId, `f${idx}_${s}@test.local`, `Friend ${idx}`));
  return fId;
};

let lastRes;
for (let i = 1; i <= 4; i++) {
  lastRes = recordScopedQualifiedReferral({
    referrerUserId: ownerId,
    referredUserId: makeFriend(i),
    walletScope: 'personal',
    meaningfulActionType: 'project_created',
    now
  });
}
assert(lastRes.ok && lastRes.creditsGranted === 0 && lastRes.remainingCarryover === 4, '4 qualified referrals grant 0 Credits with 4 carried over');

const fifth = recordScopedQualifiedReferral({
  referrerUserId: ownerId,
  referredUserId: makeFriend(5),
  walletScope: 'personal',
  meaningfulActionType: 'open_room_vote',
  now
});
assert(fifth.ok && fifth.cyclesGranted === 1 && fifth.creditsGranted === 100 && fifth.remainingCarryover === 0, '5th qualified referral grants 100 Credits (Cycle 1)');

// +7 more qualified referrals (total 12) immediately — NO cooldown blocking Cycle 2!
for (let i = 6; i <= 12; i++) {
  lastRes = recordScopedQualifiedReferral({
    referrerUserId: ownerId,
    referredUserId: makeFriend(i),
    walletScope: 'personal',
    meaningfulActionType: 'challenge_entry',
    now
  });
}
const personalAfter12 = computeScopedWalletSummary('personal', ownerId, now);
assert(lastRes.ok && lastRes.remainingCarryover === 2, 'After 12 total qualified referrals, 2 overflow referrals stay preserved for Cycle 3');
assert(personalAfter12.buckets.referral === 200, 'Recurring referrals awarded 200 Referral Credits across 2 cycles with NO cooldown block', `got=${personalAfter12.buckets.referral}`);

// Double attribution blocked across Personal & Workspace wallets
const dupRefAcrossScope = recordScopedQualifiedReferral({
  referrerUserId: ownerId,
  referredUserId: `usr_ref_f1_${s}`,
  walletScope: 'workspace',
  workspaceId: tgGroupA,
  meaningfulActionType: 'project_created',
  now
});
assert(!dupRefAcrossScope.ok && dupRefAcrossScope.status === 409, 'Same referred user cannot be rewarded in both Personal & Workspace wallets');

// Workspace referral requires verified membership
const nonMemberFriend = makeFriend(99);
const unverifiedWsRef = recordScopedQualifiedReferral({
  referrerUserId: ownerId,
  referredUserId: nonMemberFriend,
  walletScope: 'workspace',
  workspaceId: tgGroupA,
  meaningfulActionType: 'project_created',
  now
});
assert(!unverifiedWsRef.ok && unverifiedWsRef.code === 'workspace_membership_required', 'Workspace referral rejects users without verified active membership');

// 6. Pro Studio Trial (40 Credits / 7d) & Workspace Credit Operations
assert(WORKSPACE_CREDIT_OPERATIONS.scheduled_announcement.cost === 5 && WORKSPACE_CREDIT_OPERATIONS.advanced_analytics_report.cost === 10, 'Workspace credit operations match 5/10 Credit tiers');
const trialForbidden = activateWorkspaceProStudioTrial(memberId, tgGroupA, { now });
assert(!trialForbidden.ok && trialForbidden.status === 403, 'Non-owner cannot activate Pro Studio Trial');
const proTrial = activateWorkspaceProStudioTrial(ownerId, tgGroupA, { now });
assert(proTrial.ok && proTrial.wallet.totalBalance === 10, 'Pro Studio Trial deducts 40 Credits from TG Group A (50 -> 10)');

for (let i = 0; i < 3; i++) {
  const sp = runWorkspaceCreditOperation(ownerId, tgGroupA, 'scheduled_announcement', { idempotencyKey: `sp_${i}_${s}`, now });
  assert(sp.ok && sp.paidWith === 'pro_studio_trial' && sp.cost === 0, `Trial scheduled post #${i + 1}/3 uses trial allowance (0 extra credits)`);
}
const sp4 = runWorkspaceCreditOperation(ownerId, tgGroupA, 'scheduled_announcement', { idempotencyKey: `sp_4_${s}`, now });
assert(sp4.ok && sp4.paidWith === 'workspace_wallet' && sp4.cost === 5 && sp4.wallet.totalBalance === 5, '4th scheduled post charges 5 Credits from TG Group A Wallet (10 -> 5)');

const plus8Days = new Date(now.getTime() + 8 * 86_400_000);
const expiredTrial = getActiveWorkspaceProTrial(tgGroupA, plus8Days);
assert(expiredTrial === null && db.communities.some((c) => c.id === tgGroupA), 'After 8 days Pro Studio Trial expires cleanly without deleting workspace data');

// 7. Owner Promo Post Campaign (50 Workspace Promo Credits, VERIFIED ONLY, 1 / 30d)
const badUrl = submitPromoPostClaim(ownerId, tgGroupB, { postUrl: 'javascript:alert(1)', platform: 'x', now });
assert(!badUrl.ok && badUrl.status === 400, 'Promo post rejects unsafe URL scheme');

const submit1 = submitPromoPostClaim(ownerId, tgGroupB, { postUrl: `https://x.com/owner/status/${s}`, platform: 'x', now });
assert(submit1.ok && submit1.submission.status === 'pending_verification' && submit1.submission.rewardCredits === 0, 'Promo post submission grants ZERO credits before verification');
const wsBBeforeVerify = computeScopedWalletSummary('workspace', tgGroupB, now);
assert(wsBBeforeVerify.totalBalance === 50, 'Workspace B balance stays unchanged while promo post is pending');

const dupUrl = submitPromoPostClaim(ownerId, tgGroupB, { postUrl: `https://x.com/owner/status/${s}`, platform: 'x', now });
assert(!dupUrl.ok && dupUrl.status === 409, 'Duplicate promo post URL is rejected');

const ownerSelfVerify = verifyPromoPostClaim(ownerId, submit1.submission.id, { decision: 'approve', now });
assert(!ownerSelfVerify.ok && ownerSelfVerify.status === 403, 'Owner cannot self-approve own promo post (admin required)');

const adminApprove = verifyPromoPostClaim(adminId, submit1.submission.id, { decision: 'approve', reviewNote: 'Verified tracking link live', now });
assert(adminApprove.ok && adminApprove.creditsGranted === 50 && adminApprove.wallet.buckets.promotional === 50 && adminApprove.wallet.totalBalance === 100, 'Admin verification awards 50 Workspace Promo Credits strictly to TG Group B');

const secondPromoWithin30d = submitPromoPostClaim(ownerId, tgGroupB, { postUrl: `https://x.com/owner/status/2_${s}`, platform: 'x', now });
assert(!secondPromoWithin30d.ok && secondPromoWithin30d.status === 429, 'Second promo post claim on same workspace within 30 days is blocked');

// 8. Multi-role single user sanity check: TG Group B promo credits NEVER bleed into DC Server B
assert(computeScopedWalletSummary('workspace', dcServerB, now).totalBalance === 0, 'TG Group B promo credits do NOT affect DC Server B');

// 9. Strict Billing-Owner RBAC: Moderator & delegated community admin MUST receive 403
const modId = `usr_dual_mod_${s}`;
const delegatedAdminId = `usr_dual_cadmin_${s}`;
const rbacWs = `comm_rbac_${s}`;
db.users.push(
  mkUser(modId, `mod_${s}@test.local`, 'Workspace Moderator', 'member'),
  mkUser(delegatedAdminId, `cadmin_${s}@test.local`, 'Delegated Admin', 'member')
);
db.communities.push(mkComm(rbacWs, 'RBAC Test WS', ownerId, 'discord'));
db.memberships.push(
  { id: `m_mod_${s}`, communityId: rbacWs, userId: modId, role: 'moderator', status: 'verified', joinedAt: now.toISOString() },
  { id: `m_cadmin_${s}`, communityId: rbacWs, userId: delegatedAdminId, role: 'admin', status: 'verified', joinedAt: now.toISOString() }
);
const modTrial = claimWorkspaceTrialCredits(modId, rbacWs, now);
const cAdminTrial = claimWorkspaceTrialCredits(delegatedAdminId, rbacWs, now);
assert(!modTrial.ok && modTrial.status === 403, 'Moderator cannot claim Workspace Trial (403)');
assert(!cAdminTrial.ok && cAdminTrial.status === 403, 'Delegated community admin cannot claim Workspace Trial (403)');

const ownerRbacTrial = claimWorkspaceTrialCredits(ownerId, rbacWs, now);
assert(ownerRbacTrial.ok && ownerRbacTrial.creditsGranted === 50, 'Actual billing owner claims RBAC WS trial (50)');

const modProTrial = activateWorkspaceProStudioTrial(modId, rbacWs, { now });
const cAdminProTrial = activateWorkspaceProStudioTrial(delegatedAdminId, rbacWs, { now });
assert(!modProTrial.ok && modProTrial.status === 403, 'Moderator cannot activate Pro Studio Trial (403)');
assert(!cAdminProTrial.ok && cAdminProTrial.status === 403, 'Delegated community admin cannot activate Pro Studio Trial (403)');

const modPromo = submitPromoPostClaim(modId, rbacWs, { postUrl: `https://x.com/mod/status/${s}`, platform: 'x', now });
const cAdminPromo = submitPromoPostClaim(delegatedAdminId, rbacWs, { postUrl: `https://x.com/cadmin/status/${s}`, platform: 'x', now });
assert(!modPromo.ok && modPromo.status === 403, 'Moderator cannot submit owner promo campaign claim (403)');
assert(!cAdminPromo.ok && cAdminPromo.status === 403, 'Delegated community admin cannot submit owner promo campaign claim (403)');

// 10. Concurrent Double-Spend Protection via withWalletLock (50 balance vs two simultaneous 40-Cr Pro Trials)
const raceRes = await Promise.all([
  withWalletLock(`workspace:${rbacWs}`, async () => {
    await new Promise((r) => setTimeout(r, 15));
    return activateWorkspaceProStudioTrial(ownerId, rbacWs, { now });
  }),
  withWalletLock(`workspace:${rbacWs}`, async () => {
    await new Promise((r) => setTimeout(r, 5));
    return activateWorkspaceProStudioTrial(ownerId, rbacWs, { now });
  })
]);
const raceOk = raceRes.filter((r) => r.ok);
const raceFail = raceRes.filter((r) => !r.ok);
assert(raceOk.length === 1 && raceFail.length === 1, 'withWalletLock allows strictly ONE concurrent 40-Cr Pro Studio Trial from 50 balance');
assert(raceFail[0] && (raceFail[0].status === 402 || raceFail[0].status === 409), 'Second concurrent Pro Studio Trial rejected with 402/409');
assert(computeScopedWalletSummary('workspace', rbacWs, now).totalBalance === 10, 'Workspace balance after concurrent race is strictly 10 (no negative/double spend)');

// 11. FIFO Earliest-Expiry-First consumedFrom attribution
const fifoWs = `comm_fifo_${s}`;
db.communities.push(mkComm(fifoWs, 'FIFO WS', ownerId, 'telegram'));
grantScopedCredits({
  walletScope: 'workspace',
  userId: ownerId,
  workspaceId: fifoWs,
  amount: 50,
  creditCategory: 'purchased',
  source: 'purchased_pack',
  idempotencyKey: `fifo_purch_${s}`,
  now
});
grantScopedCredits({
  walletScope: 'workspace',
  userId: ownerId,
  workspaceId: fifoWs,
  amount: 20,
  creditCategory: 'promotional',
  source: 'promo_campaign',
  idempotencyKey: `fifo_promo_${s}`,
  expiresAt: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
  now
});
grantScopedCredits({
  walletScope: 'workspace',
  userId: ownerId,
  workspaceId: fifoWs,
  amount: 10,
  creditCategory: 'trial',
  source: 'trial_grant',
  idempotencyKey: `fifo_trial_${s}`,
  expiresAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
  now
});
const fifoSpend = spendScopedCredits({
  walletScope: 'workspace',
  userId: ownerId,
  workspaceId: fifoWs,
  cost: 15,
  source: 'workspace_op',
  relatedAction: 'scheduled_announcement',
  idempotencyKey: `fifo_spend_${s}`,
  now
});
assert(
  fifoSpend.ok &&
    fifoSpend.transaction.meta?.consumptionPolicy === 'earliest_expiry_first' &&
    fifoSpend.transaction.meta?.consumedFrom?.trial === 10 &&
    fifoSpend.transaction.meta?.consumedFrom?.promotional === 5 &&
    fifoSpend.transaction.meta?.consumedFrom?.purchased === 0,
  'FIFO spend consumes earliest-expiry trial (10) then promotional (5) before purchased (0)',
  JSON.stringify(fifoSpend.ok ? fifoSpend.transaction.meta : fifoSpend)
);

// 12. Scoped recurring referral summary & Workspace economy snapshot shapes
const refSummary = getScopedRecurringReferralSummary('personal', ownerId, now);
assert(
  refSummary.qualifiedTotal === 12 &&
    refSummary.cyclesCompleted === 2 &&
    refSummary.creditsEarnedTotal === 200 &&
    refSummary.carryoverCount === 2 &&
    refSummary.noCooldownBlockingCycles === true,
  'getScopedRecurringReferralSummary returns exact cumulative metrics (12 total, 2 cycles, 200 Cr, 2 carryover)',
  JSON.stringify(refSummary)
);
const ownerSnap = getWorkspaceEconomySnapshot(ownerId, tgGroupB, now, {});
const modSnap = getWorkspaceEconomySnapshot(modId, tgGroupB, now, {});
assert(
  ownerSnap.isBillingOwner === true &&
    modSnap.isBillingOwner === false &&
    ownerSnap.whopCreditPackReadiness.anyConfigured === false &&
    ownerSnap.promoCampaign.submissions.length === 1,
  'getWorkspaceEconomySnapshot enforces isBillingOwner flag and reports unconfigured Whop Credit Pack Plan IDs honestly'
);

console.log(`Dual Wallets & Spec Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

