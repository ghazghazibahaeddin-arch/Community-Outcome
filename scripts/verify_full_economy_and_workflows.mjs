// Community Outcome — End-to-End Economic Scenario, 4-Scope Isolation & Feature Workflow Verification
// Exercises real Next.js API route handlers + domain services, then cleanly restores the database snapshot.
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { getDatabase, saveDatabase } from '../lib/db/store';
import { createSession, SESSION_COOKIE_NAME } from '../lib/services/auth';
import {
  buildDiscoveryRadar,
  buildMyNextMoves,
  createOpenProject,
  createSkillExchangeListing,
  forkKnowledgeResource,
  forkOpenProject,
  forkRelayChallenge,
  getGrowthDashboardForUser,
  getPublicOutcomeView,
  passRelayChallenge,
  proposeSkillExchange,
  respondInOpenRoom,
  respondSkillExchangeMatch,
  voteInOpenRoom
} from '../lib/services/growthEngineService';
import {
  attributeReferralSignup,
  expireStaleCredits,
  getActivePersonalBoost,
  getCreditWalletSummary,
  getReferralRewardSummary,
  refreshReferralQualification,
  runPaidPersonalOperation,
  tryGrantReferralBoost
} from '../lib/services/personalEconomyService';
import { isSubscriptionProEffective } from '../lib/services/subscriptionService';
import { POST as postGrowth } from '../app/api/growth/route';
import { POST as postPublicGrowth } from '../app/api/public/growth/[type]/[id]/route';

let passed = 0;
let failed = 0;

function assert(cond, name, detail = '') {
  if (cond) {
    console.log(`  PASS  ${name}`);
    passed++;
  } else {
    console.error(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
    failed++;
  }
}

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

function makeReq(url, body, cookie, headers = {}) {
  const origin = new URL(url).origin;
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Host: new URL(url).host,
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers
    },
    body: JSON.stringify(body)
  });
}

async function run() {
  console.log('=== FULL ECONOMY, 4-SCOPE ISOLATION & WORKFLOW VERIFICATION ===');
  const db = getDatabase();
  const snapshot = structuredClone(db);

  try {
    const suffix = `eco_${Date.now()}`;
    const origin = 'http://127.0.0.1:3000';
    const userAId = `usr_a_${suffix}`;
    const userBId = `usr_b_${suffix}`;
    const revokedCommId = `comm_rev_${suffix}`;
    const commBId = `comm_b_${suffix}`;
    const commCId = `comm_c_${suffix}`;
    const nowIso = new Date().toISOString();

    const makeUser = (id, email, name, extra = {}) => ({
      id,
      name,
      email,
      passwordHash: 'hash_not_used',
      role: 'member',
      platformRole: 'user',
      identities: {},
      personalPreferences: { onboardingCompletedAt: nowIso },
      createdAt: nowIso,
      ...extra
    });

    db.users.push(
      makeUser(userAId, `a_${suffix}@example.test`, 'User A'),
      makeUser(userBId, `b_${suffix}@example.test`, 'Owner B', { role: 'community_owner' })
    );
    db.authAccounts = db.authAccounts || [];
    db.authAccounts.push(
      { id: userAId, email: `a_${suffix}@example.test`, emailVerified: true },
      { id: userBId, email: `b_${suffix}@example.test`, emailVerified: true }
    );

    // Communities for revocation & workspace isolation tests
    db.communities.push(
      { id: revokedCommId, name: 'Revoked Test Comm', slug: `rev-${suffix}`, ownerId: userBId, createdAt: nowIso },
      { id: commBId, name: 'TG Group B', slug: `tg-b-${suffix}`, ownerId: userBId, platform: 'telegram', createdAt: nowIso },
      { id: commCId, name: 'DC Server C', slug: `dc-c-${suffix}`, ownerId: userBId, platform: 'discord', createdAt: nowIso }
    );
    db.memberships.push({
      id: `mem_rev_${suffix}`,
      communityId: revokedCommId,
      userId: userAId,
      role: 'member',
      status: 'left',
      joinedAt: nowIso
    });
    db.requests.push({
      id: `req_rev_${suffix}`,
      communityId: revokedCommId,
      creatorId: userBId,
      title: 'Revoked community secret request',
      description: 'Should never appear in My Next Move for a left member.',
      status: 'open',
      createdAt: nowIso
    });

    // Clear-scope workspace subscriptions: TG Group B = active Pro, DC Server C = Free
    const futureIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
    db.workspaceSubscriptions = db.workspaceSubscriptions || [];
    db.workspaceSubscriptions.push(
      {
        id: `sub_b_${suffix}`,
        communityId: commBId,
        scopeKey: `telegram:tg_${suffix}`,
        ownerId: userBId,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: futureIso,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: `sub_c_${suffix}`,
        communityId: commCId,
        scopeKey: `discord:dc_${suffix}`,
        ownerId: userBId,
        tier: 'free',
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso
      }
    );
    saveDatabase(db);

    const sessA = createSession(userAId);
    const cookieA = `${SESSION_COOKIE_NAME}=${sessA.rawToken}`;

    // 1. CSRF check fix: untrusted origin in production context MUST return 403 on POST /api/growth
    const csrfBadRes = await postGrowth(
      makeReq(
        `${origin}/api/growth`,
        { action: 'create_project', payload: { title: 'CSRF Test' } },
        cookieA,
        { Origin: 'https://evil.attacker.example' }
      ),
      { env: { NODE_ENV: 'production', APP_URL: origin } }
    );
    assert(csrfBadRes.status === 403, 'CSRF fix: POST /api/growth rejects untrusted Origin with 403 under prod env', `status=${csrfBadRes.status}`);

    // 2. Personal Free Limits via real POST /api/growth route (3 active projects, 4th -> 429)
    const createdProjectIds = [];
    for (let i = 1; i <= 3; i++) {
      const res = await postGrowth(
        makeReq(`${origin}/api/growth`, {
          action: 'create_project',
          payload: { title: `Project ${i} ${suffix}`, scope: 'personal' }
        }, cookieA)
      );
      const json = await res.json();
      assert(res.status === 201 && json.success && json.result?.id, `Project #${i} created (HTTP 201)`);
      if (json.result?.id) createdProjectIds.push(json.result.id);
    }
    const p4Res = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'create_project',
        payload: { title: `Project 4 blocked ${suffix}`, scope: 'personal' }
      }, cookieA)
    );
    const p4Json = await p4Res.json();
    assert(p4Res.status === 429 && p4Json.code === 'quota_exceeded', 'Project #4 blocked with HTTP 429 quota_exceeded', `status=${p4Res.status} code=${p4Json.code}`);

    // 3. Open Rooms quota (2 rooms/mo, 3rd -> 429)
    const roomIds = [];
    for (let i = 1; i <= 2; i++) {
      const res = await postGrowth(
        makeReq(`${origin}/api/growth`, {
          action: 'create_room',
          payload: {
            type: 'help_decide',
            title: `Logo Decision ${i}`,
            question: 'Which logo fits best?',
            scope: 'public',
            options: [{ label: 'Logo A' }, { label: 'Logo B' }]
          }
        }, cookieA)
      );
      const json = await res.json();
      assert(res.status === 201 && json.result?.id, `Open Room #${i} created (HTTP 201)`);
      if (json.result?.id) roomIds.push(json.result.id);
    }
    const r3Res = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'create_room',
        payload: {
          type: 'quick_vote',
          title: 'Room 3 Blocked',
          question: 'Should be blocked?',
          scope: 'public',
          options: [{ label: 'Yes' }, { label: 'No' }]
        }
      }, cookieA)
    );
    const r3Json = await r3Res.json();
    assert(r3Res.status === 429 && r3Json.code === 'quota_exceeded', 'Open Room #3 blocked with HTTP 429 quota_exceeded', `status=${r3Res.status} code=${r3Json.code}`);

    // 4. Open Room 30 responses limit enforced on BOTH direct responses AND vote_note reasons!
    const testRoomId = roomIds[0];
    const testRoom = getDatabase().openRooms.find((r) => r.id === testRoomId);
    for (let i = 1; i <= 30; i++) {
      const rsp = respondInOpenRoom(testRoomId, {
        authorName: `Guest ${i}`,
        body: `Thoughtful feedback response number ${i}`
      });
      if (!rsp.ok) {
        assert(false, `Seeded response #${i} failed unexpectedly`, rsp.error);
        break;
      }
    }
    assert(testRoom.responses.length === 30, 'Open Room #1 reached exactly 30 responses');

    const rsp31 = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'respond_room',
        payload: { roomId: testRoomId, body: 'Response 31 should be blocked by quota' }
      }, cookieA)
    );
    const rsp31Json = await rsp31.json();
    assert(rsp31.status === 429 && rsp31Json.code === 'quota_exceeded', 'Direct response #31 blocked with HTTP 429 quota_exceeded', `status=${rsp31.status} code=${rsp31Json.code}`);

    const voteNoteRes = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'vote_room',
        payload: {
          roomId: testRoomId,
          optionId: testRoom.options[0].id,
          reason: 'Trying to bypass 30-response cap via vote note!'
        }
      }, cookieA)
    );
    const voteNoteJson = await voteNoteRes.json();
    assert(voteNoteRes.status === 429 && voteNoteJson.code === 'quota_exceeded', 'BUG #1 FIXED: Vote with reason (vote_note) #31 blocked with HTTP 429 quota_exceeded', `status=${voteNoteRes.status} code=${voteNoteJson.code}`);
    assert(testRoom.responses.length === 30, 'Open Room response count stayed at 30 after blocked vote_note');

    // Pure vote without note still works cleanly
    const plainVote = voteInOpenRoom(testRoomId, {
      optionId: testRoom.options[0].id,
      userId: userAId
    });
    assert(plainVote.ok === true, 'Vote WITHOUT note still succeeds even when response cap is 30');

    // 5. Public guest anti-burst vote rate limit (blocks cookie-clearing rapid spam on same IP+UA)
    const pubRoomId = roomIds[1];
    const pubRoom = getDatabase().openRooms.find((r) => r.id === pubRoomId);
    const spamHeaders = { 'x-forwarded-for': '203.0.113.77', 'user-agent': 'SpamBotTest/1.0', 'accept-language': 'en' };
    const gv1 = await postPublicGrowth(
      makeReq(`${origin}/api/public/growth/room/${pubRoomId}`, { action: 'vote', optionId: pubRoom.options[0].id }, null, spamHeaders),
      { params: Promise.resolve({ type: 'room', id: pubRoomId }) }
    );
    const gv2 = await postPublicGrowth(
      makeReq(`${origin}/api/public/growth/room/${pubRoomId}`, { action: 'vote', optionId: pubRoom.options[0].id }, null, spamHeaders),
      { params: Promise.resolve({ type: 'room', id: pubRoomId }) }
    );
    const gv3 = await postPublicGrowth(
      makeReq(`${origin}/api/public/growth/room/${pubRoomId}`, { action: 'vote', optionId: pubRoom.options[0].id }, null, spamHeaders),
      { params: Promise.resolve({ type: 'room', id: pubRoomId }) }
    );
    const gv3Json = await gv3.json();
    assert(gv1.status === 200 && gv2.status === 200 && gv3.status === 429 && gv3Json.code === 'vote_burst_limited', 'Public guest cookie-clear burst blocked with 429 vote_burst_limited', `statuses=[${gv1.status},${gv2.status},${gv3.status}] code=${gv3Json.code}`);

    // 6. Challenge Relay quota (2/mo, 3rd -> 429) + new pass_relay_challenge endpoint
    const relayIds = [];
    for (let i = 1; i <= 2; i++) {
      const res = await postGrowth(
        makeReq(`${origin}/api/growth`, {
          action: 'create_relay_challenge',
          payload: { title: `Relay ${i}`, description: 'Build a tiny useful tool and pass it on.' }
        }, cookieA)
      );
      const json = await res.json();
      assert(res.status === 201 && json.result?.id, `Relay Challenge #${i} created (HTTP 201)`);
      if (json.result?.id) relayIds.push(json.result.id);
    }
    const ch3Res = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'create_relay_challenge',
        payload: { title: 'Relay 3 blocked', description: 'Should hit monthly limit.' }
      }, cookieA)
    );
    const ch3Json = await ch3Res.json();
    assert(ch3Res.status === 429 && ch3Json.code === 'quota_exceeded', 'Relay Challenge #3 blocked with HTTP 429 quota_exceeded', `status=${ch3Res.status} code=${ch3Json.code}`);

    const passRes = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'pass_relay_challenge',
        payload: { challengeId: relayIds[0] }
      }, cookieA)
    );
    const passJson = await passRes.json();
    assert(passRes.status === 200 && passJson.result?.challenge?.invitePassCount === 1 && passJson.result?.sharePath === `/relay/${relayIds[0]}`, 'GAP FIXED: pass_relay_challenge increments invitePassCount and returns sharePath');

    const targetCh = getDatabase().relayChallenges.find((c) => c.id === relayIds[0]);
    targetCh.status = 'closed';
    const passClosed = passRelayChallenge(userAId, relayIds[0]);
    assert(!passClosed.ok && passClosed.status === 400, 'passRelayChallenge rejects closed challenges');
    targetCh.status = 'active';

    // 7. Referral Reward Engine: self, duplicate, incomplete blocked; shared IP/deviceSignalHash NOT rejected;
    //    5 qualified friends -> 7d Personal Boost + 100 Promo Credits (20/day cap, 60d cooldown, non-stacking)
    const selfRef = attributeReferralSignup({ referrerUserId: userAId, referredUserId: userAId });
    assert(selfRef.record?.status === 'disqualified' && selfRef.record?.disqualificationReason === 'self_referral', 'Self-referral is disqualified');

    const dupId = `usr_dup_${suffix}`;
    db.users.push(makeUser(dupId, `a_${suffix}@example.test`, 'Dup Email'));
    db.authAccounts.push({ id: dupId, email: `a_${suffix}@example.test`, emailVerified: true });
    const dupRef = attributeReferralSignup({ referrerUserId: userAId, referredUserId: dupId });
    assert(dupRef.record?.status === 'disqualified' && dupRef.record?.disqualificationReason === 'duplicate_identity', 'Duplicate identity referral is disqualified');

    // Create 5 distinct verified friends sharing the SAME deviceSignalHash (must NOT be disqualified!)
    const baseNow = new Date();
    const sharedHash = `shared_nat_${suffix}`;
    for (let i = 1; i <= 5; i++) {
      const fId = `usr_f${i}_${suffix}`;
      db.users.push(makeUser(fId, `friend${i}_${suffix}@example.test`, `Friend ${i}`));
      db.authAccounts.push({ id: fId, email: `friend${i}_${suffix}@example.test`, emailVerified: true });
      const attr = attributeReferralSignup({ referrerUserId: userAId, referredUserId: fId, deviceSignalHash: sharedHash, now: baseNow });
      assert(attr.ok && attr.record?.status !== 'disqualified', `Friend #${i} with shared IP/device hash is NOT auto-disqualified`);
      // Meaningful action via newly wired submit_relay_result / add_feedback_response / focus_sprint
      const fSess = createSession(fId);
      const fCookie = `${SESSION_COOKIE_NAME}=${fSess.rawToken}`;
      if (i === 1) {
        await postGrowth(makeReq(`${origin}/api/growth`, {
          action: 'submit_relay_result',
          payload: { challengeId: relayIds[0], summary: 'Completed relay challenge with clear written outcome!' }
        }, fCookie));
      } else if (i === 2) {
        const spr = await postGrowth(makeReq(`${origin}/api/growth`, {
          action: 'start_focus_sprint',
          payload: { title: 'Sprint for friend 2', durationMinutes: 10, scope: 'personal' }
        }, fCookie));
        const sprJson = await spr.json();
        await postGrowth(makeReq(`${origin}/api/growth`, {
          action: 'complete_focus_sprint',
          payload: { sprintId: sprJson.result.id, summary: 'Finished sprint task cleanly.' }
        }, fCookie));
      } else {
        refreshReferralQualification(fId, { meaningfulActionType: 'project_created', now: baseNow });
      }
    }

    const boost = getActivePersonalBoost(userAId, baseNow);
    const walletAfterGrant = getCreditWalletSummary(userAId, baseNow);
    const refSummary = getReferralRewardSummary(userAId, baseNow);
    assert(Boolean(boost && boost.status === 'active'), '5 qualified referrals automatically grant 7-day Personal Boost');
    assert(walletAfterGrant.totalBalance === 100 && walletAfterGrant.promoBalance === 100, '5 qualified referrals grant exactly 100 Promotional Credits', `total=${walletAfterGrant.totalBalance} promo=${walletAfterGrant.promoBalance}`);
    assert(refSummary.grantsWorkspacePro === false && refSummary.cardRequired === false, 'Referral reward explicitly grantsWorkspacePro=false & cardRequired=false');

    // Non-stacking & 60-day cooldown
    const secondGrant = tryGrantReferralBoost(userAId, baseNow);
    assert(!secondGrant.granted && Boolean(secondGrant.reason), 'Second Boost within 60-day cooldown is blocked (non-stacking)');

    // 8. Paid operations with Credits: medium (5) + heavy (10) -> balance 85, idempotency safe, 20/day cap enforced
    const opMed = runPaidPersonalOperation(userAId, 'skill_proof_readiness_audit', { idempotencyKey: `med_${suffix}`, now: baseNow });
    assert(opMed.ok && opMed.cost === 5 && opMed.wallet.totalBalance === 95, 'Medium operation spends 5 credits -> balance 95', `ok=${opMed.ok} bal=${opMed.ok ? opMed.wallet.totalBalance : 'err'}`);
    const opMedDup = runPaidPersonalOperation(userAId, 'skill_proof_readiness_audit', { idempotencyKey: `med_${suffix}`, now: baseNow });
    assert(opMedDup.ok && opMedDup.duplicate === true && opMedDup.wallet.totalBalance === 95, 'Duplicate idempotencyKey does NOT double-charge', `ok=${opMedDup.ok} bal=${opMedDup.ok ? opMedDup.wallet.totalBalance : 'err'}`);
    const opHeavy = runPaidPersonalOperation(userAId, 'weekly_story_full_export', { idempotencyKey: `hvy_${suffix}`, now: baseNow });
    assert(opHeavy.ok && opHeavy.cost === 10 && opHeavy.wallet.totalBalance === 85, 'Heavy operation spends 10 credits -> balance 85', `ok=${opHeavy.ok} bal=${opHeavy.ok ? opHeavy.wallet.totalBalance : 'err'}`);

    // Daily spend limit (20 credits/day): already spent 15 today, another heavy (10) must be blocked!
    const opCap = runPaidPersonalOperation(userAId, 'weekly_story_full_export', { idempotencyKey: `cap_${suffix}`, now: baseNow });
    assert(!opCap.ok, 'Daily Boost credit spend cap (20/day) blocks spending 25 total in one day', `ok=${opCap.ok} code=${opCap.code}`);

    // 9. After +8 days: Boost expires & unused credits expire, while User A's 3 existing projects REMAIN!
    const plus8Days = new Date(baseNow.getTime() + 8 * 86_400_000);
    expireStaleCredits(userAId, plus8Days);
    const boostExpired = getActivePersonalBoost(userAId, plus8Days);
    const walletExpired = getCreditWalletSummary(userAId, plus8Days);
    const stillExistingProjects = getDatabase().openProjects.filter((p) => p.ownerId === userAId);
    assert(boostExpired === null, 'After +8 days Personal Boost is expired');
    assert(walletExpired.totalBalance === 0 && walletExpired.promoBalance === 0, 'After +8 days unused promo credits expire cleanly to 0', `total=${walletExpired.totalBalance} promo=${walletExpired.promoBalance}`);
    assert(stillExistingProjects.length === 3, 'Existing 3 user projects remain preserved after Boost expiration');

    // 10. 4-Scope Isolation: TG Group B Pro does NOT unlock DC Server C; User A Boost/Credits NEVER affect Workspaces
    const subB = getDatabase().workspaceSubscriptions.find((s) => s.id === `sub_b_${suffix}`);
    const subC = getDatabase().workspaceSubscriptions.find((s) => s.id === `sub_c_${suffix}`);
    assert(isSubscriptionProEffective(subB, baseNow) === true, 'Owner B TG Group B workspace is Pro');
    assert(isSubscriptionProEffective(subC, baseNow) === false, 'Owner B DC Server C workspace stays Free (strict per-workspace billing)');

    // 11. My Next Move: max 3 items AND excludes left/revoked community membership requests
    const moves = buildMyNextMoves(userAId, 30);
    assert(moves.length <= 3, 'BUG #2 FIXED: buildMyNextMoves returns at most 3 items', `len=${moves.length}`);
    assert(!moves.some((m) => m.targetId === `req_rev_${suffix}`), 'BUG #3 FIXED: buildMyNextMoves excludes help requests from left/revoked communities');

    // 12. Structural inventory verification: 26 Action Links & Discover & Play features
    const typesSrc = read('lib/types/index.ts');
    const linkMatches = typesSrc.match(/link_\d{1,2}_[a-z_]+|hub_multipurpose/g) || [];
    const uniqueLinks = new Set(linkMatches);
    assert(uniqueLinks.size >= 26, 'All 26 Action Link types present in lib/types/index.ts', `found=${uniqueLinks.size}`);

    const dpSrc = read('components/DiscoverPlaySection.tsx');
    const dpKeys = [
      'experience_check_in', 'experience_complete_daily_quest', 'weeklyRecap', 'smallWins', 'leaderboard',
      'badgeCatalog', 'teams', 'kudosWall', 'qotd', 'skillOfTheWeek',
      'helpRadar', 'impactCounter', 'communityMemory', 'milestones', 'experience_request_meet_match'
    ];
    const missingDp = dpKeys.filter((k) => !dpSrc.includes(k));
    assert(missingDp.length === 0, 'Core Discover & Play features wired in DiscoverPlaySection.tsx', `missing=${missingDp.join(',')}`);

    // 13. Skill Exchange suggested matches (public-only) + independent Portfolio opt-in consent
    const peerBId = `usr_b_${suffix}`;
    const offerA = createSkillExchangeListing(userAId, {
      kind: 'offer',
      title: 'TypeScript API Review',
      description: 'Happy to review TypeScript backend APIs and error handling.',
      skills: ['TypeScript', 'API Design'],
      scope: 'public'
    });
    const needB = createSkillExchangeListing(peerBId, {
      kind: 'need',
      title: 'Need TypeScript Review',
      description: 'Looking for someone to review my small API module.',
      skills: ['TypeScript'],
      scope: 'public'
    });
    const privateNeedB = createSkillExchangeListing(peerBId, {
      kind: 'need',
      title: 'Private Community Need',
      description: 'Should never appear in cross-user public suggestions.',
      skills: ['TypeScript'],
      scope: 'community',
      communityId: `comm_b_${suffix}`
    });
    const dashA = getGrowthDashboardForUser(userAId);
    const sugIds = (dashA.exchangeSuggestions || []).map((s) => s.listing.id);
    assert(offerA.ok && needB.ok && sugIds.includes(needB.listing.id), 'Dashboard exchangeSuggestions pairs public offer <-> need with shared skills');
    assert(!privateNeedB.ok || !sugIds.includes(privateNeedB.listing.id), 'Private/community Skill Exchange listings excluded from public suggested matches');

    if (offerA.ok && needB.ok) {
      const prop = proposeSkillExchange(peerBId, {
        listingId: offerA.listing.id,
        counterListingId: needB.listing.id,
        message: 'Would love to swap API review for UX feedback!'
      });
      assert(prop.ok, 'Peer B proposes mutual exchange');
      if (prop.ok) {
        const acc = respondSkillExchangeMatch(userAId, prop.match.id, 'accept');
        assert(acc.ok && acc.match.status === 'accepted', 'User A accepts mutual exchange');
        const pfBeforeA = getDatabase().portfolioItems.filter((p) => p.userId === userAId).length;
        const pfBeforeB = getDatabase().portfolioItems.filter((p) => p.userId === peerBId).length;
        // User A confirms FIRST and opts IN (private portfolio item)
        const cA = respondSkillExchangeMatch(userAId, prop.match.id, 'complete', {
          summary: 'Reviewed API routes and documented fixes.',
          addToPortfolio: true,
          portfolioIsPublic: false
        });
        assert(cA.ok && cA.match.status === 'accepted', 'First confirmation keeps status accepted awaiting second party');
        // Peer B confirms SECOND and opts OUT
        const cB = respondSkillExchangeMatch(peerBId, prop.match.id, 'complete', {
          summary: 'Got clear review notes and applied them.',
          addToPortfolio: false
        });
        const pfAfterA = getDatabase().portfolioItems.filter((p) => p.userId === userAId);
        const pfAfterB = getDatabase().portfolioItems.filter((p) => p.userId === peerBId);
        assert(cB.ok && cB.match.status === 'completed', 'Mutual confirmation completes Skill Exchange');
        assert(pfAfterA.length === pfBeforeA + 1 && pfAfterA[0].isPublic === false, 'Party A (opted in) receives private Portfolio item even though Party B confirmed second & opted out');
        assert(pfAfterB.length === pfBeforeB, 'Party B (opted out) does NOT get an unwanted Portfolio item');
      }
    }
    const dashSug = (dashA.exchangeSuggestions || []).find((s) => s.listing.id === (needB.ok ? needB.listing.id : ''));
    assert(Boolean(dashSug && Array.isArray(dashSug.matchReasons) && dashSug.matchReasons.length > 0), 'Skill Exchange suggestion explains factual matchReasons');

    // 14. Fork scope preservation & fork quota anti-bypass
    const privProj = createOpenProject(peerBId, {
      title: 'Private Draft Project',
      summary: 'Internal personal roadmap that must stay private on remix.',
      goal: 'Ship MVP privately.',
      scope: 'personal'
    });
    if (privProj.ok) {
      const forkedPriv = forkOpenProject(peerBId, privProj.project.id);
      assert(forkedPriv.ok && forkedPriv.project.scope === 'personal' && forkedPriv.project.originalAuthorId === peerBId, 'Forking own private project preserves personal scope (never leaks to public)');
    } else {
      assert(false, 'Failed to create private project for fork scope test', privProj.error);
    }

    // User A already hit monthly challenge quota (2/2) earlier in test 6 (now after +8d boost expired too)
    const forkBlockedRes = await postGrowth(
      makeReq(`${origin}/api/growth`, {
        action: 'fork_relay_challenge',
        payload: { challengeId: relayIds[0] }
      }, cookieA)
    );
    const forkBlockedJson = await forkBlockedRes.json();
    assert(forkBlockedRes.status === 429 && forkBlockedJson.code === 'quota_exceeded', 'Fork/Remix of Challenge Relay CANNOT bypass monthly quota (429 quota_exceeded)', `status=${forkBlockedRes.status} code=${forkBlockedJson.code}`);

    // 15. Public Knowledge Resource Remix + Invite-Only Isolation + Public Outcome Record (/outcome/[matchId])
    const pubCommId = `comm_pub_${suffix}`;
    const privCommId = `comm_priv_${suffix}`;
    const liveDb = getDatabase();
    liveDb.communities.push(
      { id: pubCommId, slug: pubCommId, name: 'Public Hub', description: 'Open', category: 'Tech', avatar: '', coverImage: '', ownerId: peerBId, createdAt: new Date().toISOString(), rules: [], discordConfig: { connected: false, status: 'not_configured' }, telegramConfig: { connected: false, status: 'not_configured' }, contributionCategories: [], settings: { requireInviteCode: false } },
      { id: privCommId, slug: privCommId, name: 'Private Vault', description: 'Closed', category: 'Tech', avatar: '', coverImage: '', ownerId: peerBId, createdAt: new Date().toISOString(), rules: [], discordConfig: { connected: false, status: 'not_configured' }, telegramConfig: { connected: false, status: 'not_configured' }, contributionCategories: [], settings: { requireInviteCode: true } }
    );
    const pubArtId = `kn_pub_${suffix}`;
    const privArtId = `kn_priv_${suffix}`;
    liveDb.knowledge.push(
      { id: pubArtId, communityId: pubCommId, title: 'Open Checklist', content: 'Step by step public checklist.', category: 'guide', authorId: peerBId, createdAt: new Date().toISOString(), lastReviewedDate: new Date().toISOString(), reviewDueIntervalDays: 30, version: 1, status: 'current', sources: [] },
      { id: privArtId, communityId: privCommId, title: 'Secret Playbook', content: 'Internal invite-only guide.', category: 'internal', authorId: peerBId, createdAt: new Date().toISOString(), lastReviewedDate: new Date().toISOString(), reviewDueIntervalDays: 30, version: 1, status: 'current', sources: [] }
    );
    saveDatabase(liveDb);

    const radarA = buildDiscoveryRadar(userAId);
    const radarResIds = (radarA.resources || []).map((r) => r.id);
    assert(!radarResIds.includes(privArtId), 'Discovery Radar hides invite-only knowledge resources from non-members');

    const forkPriv = forkKnowledgeResource(userAId, privArtId);
    assert(!forkPriv.ok && forkPriv.status === 403, 'forkKnowledgeResource blocks non-members from remixing invite-only resources (403)');

    const forkPub = forkKnowledgeResource(userAId, pubArtId);
    assert(forkPub.ok && forkPub.idea.originalAuthorId === peerBId && forkPub.idea.lineage[0].body.includes('Open Checklist'), 'forkKnowledgeResource remixes public resource with full source attribution');

    const completedMatch = getDatabase().skillExchangeMatches.find((m) => m.status === 'completed' && m.initiatorId === peerBId);
    const pubOutcome = completedMatch ? getPublicOutcomeView(completedMatch.id) : null;
    assert(Boolean(pubOutcome && pubOutcome.outcomeSummary && !('email' in pubOutcome) && !('initiatorEmail' in pubOutcome)), 'Public Outcome Record (/exchange-outcome/[matchId]) returns completed outcome with zero private contact fields');

    const fakePendingId = `exm_pending_${suffix}`;
    getDatabase().skillExchangeMatches.push({
      id: fakePendingId,
      offerListingId: offerA.ok ? offerA.listing.id : 'missing',
      initiatorId: peerBId,
      recipientId: userAId,
      message: 'Pending test',
      status: 'accepted',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    assert(getPublicOutcomeView(fakePendingId) === null, 'Public Outcome Record refuses non-completed matches (returns null)');
  } finally {
    saveDatabase(snapshot);
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
