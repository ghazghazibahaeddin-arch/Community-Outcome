// Verification Suite: Forensic Audit & Repair Regression Checks
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NextRequest } from 'next/server';
import { getDatabase, saveDatabase } from '../lib/db/store.ts';
import { getPlanCatalog, getPlanCatalogEntry, MAX_COMMUNITIES_PRO, MAX_FREE_WORKSPACES_PER_OWNER } from '../lib/plans.ts';
import { verifyWhopWebhook } from '../lib/services/paymentService.ts';
import {
  getWhopPlanPricing,
  createWhopCheckoutSession,
  getBillingTargetsForOwner,
  countOwnerFreeWorkspaces
} from '../lib/services/subscriptionService.ts';
import {
  createOpenProject,
  forkOpenProject,
  createOpenRoom,
  submitSkillProof,
  reviewSkillProof,
  createSkillExchangeListing,
  proposeSkillExchange,
  respondSkillExchangeMatch,
  createRelayChallenge,
  joinRelayChallenge,
  submitRelayResult,
  forkRelayChallenge,
  createFeedbackRequest,
  addFeedbackResponse,
  createIdeaEntry,
  contributeToIdea,
  forkIdeaEntry,
  convertIdeaToProject,
  getPublicRoomView
} from '../lib/services/growthEngineService.ts';
import { registerPersonalFileMeta, getPersonalEconomySnapshot } from '../lib/services/personalEconomyService.ts';
import { GET as billingSubscriptionGet } from '../app/api/billing/subscription/route.ts';
import { GET as publicGrowthGet, POST as publicGrowthPost } from '../app/api/public/growth/[type]/[id]/route.ts';

const DB_PATH = 'data/community_os_db.json';
const backup = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;

let passed = 0;
function pass(label) {
  passed += 1;
  console.log(`PASS ${passed}: ${label}`);
}

async function run() {
  try {
    const nowIso = new Date().toISOString();
    const u1 = 'usr_fa_one';
    const u2 = 'usr_fa_two';
    const u3 = 'usr_fa_three';
    const uAdmin = 'usr_fa_admin';
    const commA = 'comm_fa_a';
    const commB = 'comm_fa_b';

    const db = getDatabase();
    db.users = (db.users || []).filter((u) => ![u1, u2, u3, uAdmin].includes(u.id));
    db.users.push(
      { id: u1, name: 'FA One', email: 'fa1@test.local', platformRole: 'user', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} },
      { id: u2, name: 'FA Two', email: 'fa2@test.local', platformRole: 'user', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} },
      { id: u3, name: 'FA Three', email: 'fa3@test.local', platformRole: 'user', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} },
      { id: uAdmin, name: 'FA Admin', email: 'admin@test.local', platformRole: 'platform_admin', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} }
    );
    db.communities = (db.communities || []).filter((c) => ![commA, commB].includes(c.id));
    db.communities.push(
      {
        id: commA,
        ownerId: u1,
        name: 'FA Community A',
        slug: 'fa-comm-a',
        description: 'Owned by u1',
        language: 'en',
        visibility: 'public',
        createdAt: nowIso,
        telegramConfig: { connected: true, groupId: '-10099112233', groupTitle: 'FA TG A' }
      },
      {
        id: commB,
        ownerId: u2,
        name: 'FA Community B',
        slug: 'fa-comm-b',
        description: 'Owned by u2',
        language: 'en',
        visibility: 'public',
        createdAt: nowIso
      }
    );
    db.memberships = (db.memberships || []).filter((m) => ![commA, commB].includes(m.communityId));
    db.memberships.push({
      id: 'mem_fa_u1_a',
      communityId: commA,
      userId: u1,
      role: 'owner',
      status: 'verified',
      joinedAt: nowIso
    });
    saveDatabase(db);

    // 1. Webhook fails closed when NODE_ENV is omitted and WHOP_WEBHOOK_SECRET is unset
    const prevNodeEnv = process.env.NODE_ENV;
    const prevWhopSecret = process.env.WHOP_WEBHOOK_SECRET;
    try {
      delete process.env.NODE_ENV;
      delete process.env.WHOP_WEBHOOK_SECRET;
      const whRes = verifyWhopWebhook(JSON.stringify({ type: 'payment.succeeded', data: {} }), {}, {});
      assert.equal(whRes.valid, false);
      assert.equal(whRes.statusCode, 503);
    } finally {
      if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
      else delete process.env.NODE_ENV;
      if (prevWhopSecret !== undefined) process.env.WHOP_WEBHOOK_SECRET = prevWhopSecret;
      else delete process.env.WHOP_WEBHOOK_SECRET;
    }
    pass('Webhook verification fails closed (503) when NODE_ENV is omitted and secret is unset');

    // 2. Pricing & checkout fail closed without WHOP_COMPANY_API_KEY
    const prevApiKey = process.env.WHOP_COMPANY_API_KEY;
    const prevAltApiKey = process.env.WHOP_API_KEY;
    try {
      delete process.env.WHOP_COMPANY_API_KEY;
      delete process.env.WHOP_API_KEY;
      const pricing = await getWhopPlanPricing({});
      assert.equal(pricing.status, 'unavailable');
      assert.equal(pricing.priceSource, 'unavailable');
      assert.equal(pricing.amount, null);
      assert.equal(pricing.minorUnits, null);
      assert.equal(pricing.checkoutUrl, '');

      const pendingBefore = (getDatabase().pendingCheckouts || []).length;
      await assert.rejects(
        () =>
          createWhopCheckoutSession({
            ownerUserId: u1,
            communityId: commA,
            scopeKey: 'telegram:-10099112233',
            email: 'fa1@test.local',
            explicitEnv: {}
          }),
        /WHOP_COMPANY_API_KEY/
      );
      const pendingAfter = (getDatabase().pendingCheckouts || []).length;
      assert.equal(pendingAfter, pendingBefore, 'No orphaned pending checkout should be created');
    } finally {
      if (prevApiKey !== undefined) process.env.WHOP_COMPANY_API_KEY = prevApiKey;
      else delete process.env.WHOP_COMPANY_API_KEY;
      if (prevAltApiKey !== undefined) process.env.WHOP_API_KEY = prevAltApiKey;
      else delete process.env.WHOP_API_KEY;
    }
    pass('Missing WHOP_COMPANY_API_KEY returns unavailable pricing (null/empty URL) and blocks checkout without orphan row');

    // 3. Central Plan Catalog consistency
    const catalog = getPlanCatalog({});
    assert.equal(Object.keys(catalog).length, 6);
    for (const platform of ['community', 'telegram', 'discord']) {
      const freeEntry = getPlanCatalogEntry(platform, 'free', {});
      const proEntry = getPlanCatalogEntry(platform, 'pro', {});
      assert.equal(freeEntry.amount, 0);
      assert.equal(freeEntry.priceSource, 'fixed_free');
      assert.equal(freeEntry.quotas.maxFreeWorkspacesPerOwner, MAX_FREE_WORKSPACES_PER_OWNER);
      assert.equal(proEntry.amount, null);
      assert.equal(proEntry.priceSource, 'unavailable');
      assert.equal(proEntry.quotas.maxCommunitiesPerSubscription, MAX_COMMUNITIES_PRO);
      assert.equal(proEntry.checkoutAvailability, 'requires_whop_api_key');
    }
    pass('Central PLAN_CATALOG enforces single-workspace caps and null unverified Pro pricing across all platforms');

    // 4. Community scope checks for Open Projects & Open Rooms
    const projNoComm = createOpenProject(u1, { title: 'No Comm Project', scope: 'community' });
    assert.equal(projNoComm.ok, false);
    const projForeign = createOpenProject(u1, { title: 'Foreign Comm Project', scope: 'community', communityId: commB });
    assert.equal(projForeign.ok, false);
    const projOwn = createOpenProject(u1, { title: 'Own Comm Project', scope: 'community', communityId: commA });
    assert.equal(projOwn.ok, true);
    assert.equal(projOwn.project.scope, 'community');
    assert.equal(projOwn.project.communityId, commA);

    const roomForeign = createOpenRoom(u1, {
      type: 'quick_vote',
      title: 'Foreign Comm Room',
      question: 'Should we run this sprint?',
      options: ['Yes', 'No'],
      scope: 'community',
      communityId: commB
    });
    assert.equal(roomForeign.ok, false);
    const roomOwn = createOpenRoom(u1, {
      type: 'quick_vote',
      title: 'Own Comm Room',
      question: 'Should we ship this feature?',
      options: ['Yes', 'No'],
      scope: 'community',
      communityId: commA
    });
    assert.equal(roomOwn.ok, true);
    assert.equal(roomOwn.room.scope, 'community');
    assert.equal(roomOwn.room.communityId, commA);
    pass('Open Projects & Open Rooms validate community membership and preserve community scope');

    // 5. Skill Proof defaults private & anti-collusion peer_reviewed vs verified
    const privProof = submitSkillProof(u1, {
      domain: 'coding',
      skillName: 'Rust',
      title: 'Private Proof Check',
      evidenceUrl: 'https://example.com/rust-proof',
      explanation: 'Built a small CLI utility for testing.'
    });
    assert.equal(privProof.ok, true);
    assert.equal(privProof.proof.isPublic, false);
    const pubBlocked = reviewSkillProof(u2, privProof.proof.id, { rating: 5, feedback: 'Trying to review private proof' });
    assert.equal(pubBlocked.ok, false);
    assert.equal(pubBlocked.status, 403);

    const pubProof = submitSkillProof(u1, {
      domain: 'coding',
      skillName: 'Go',
      title: 'Public Proof Anti-Collusion',
      evidenceUrl: 'https://example.com/go-proof',
      explanation: 'Built a typed HTTP middleware with tests.',
      isPublic: true
    });
    assert.equal(pubProof.ok, true);
    const pr1 = reviewSkillProof(u2, pubProof.proof.id, { rating: 5, feedback: 'Looks solid and clean!', recommendsVerify: true });
    assert.equal(pr1.ok, true);
    assert.equal(pr1.proof.status, 'peer_reviewed');
    const pr2 = reviewSkillProof(u3, pubProof.proof.id, { rating: 5, feedback: 'Agree with peer review!', recommendsVerify: true });
    assert.equal(pr2.ok, true);
    assert.equal(pr2.proof.status, 'peer_reviewed', 'Two peer accounts must NOT auto-verify');
    const prAdmin = reviewSkillProof(uAdmin, pubProof.proof.id, { rating: 5, feedback: 'Evidence verified independently.', recommendsVerify: true });
    assert.equal(prAdmin.ok, true);
    assert.equal(prAdmin.proof.status, 'verified');
    assert.ok(Array.isArray(prAdmin.proof.verificationHistory) && prAdmin.proof.verificationHistory.length === 2);
    pass('Skill Proofs default private, separate peer_reviewed from verified, and record verification history');

    // 6. Skill Exchange counter-listing validation & dual confirmation
    const off1 = createSkillExchangeListing(u1, {
      kind: 'offer',
      title: 'Offer TS Help',
      description: 'Offering detailed TypeScript review sessions.',
      skills: ['ts']
    });
    const off2 = createSkillExchangeListing(u2, {
      kind: 'offer',
      title: 'Offer CSS Help',
      description: 'Offering detailed Tailwind CSS review sessions.',
      skills: ['css']
    });
    const need2 = createSkillExchangeListing(u2, {
      kind: 'need',
      title: 'Need TS Help',
      description: 'Looking for help with strict TypeScript generics.',
      skills: ['ts']
    });
    const sameKindProp = proposeSkillExchange(u2, {
      listingId: off1.listing.id,
      counterListingId: off2.listing.id,
      message: 'Attempting offer-to-offer mismatch.'
    });
    assert.equal(sameKindProp.ok, false);
    const foreignCounterProp = proposeSkillExchange(u3, {
      listingId: off1.listing.id,
      counterListingId: need2.listing.id,
      message: 'Attempting someone else counter listing.'
    });
    assert.equal(foreignCounterProp.ok, false);
    const okProp = proposeSkillExchange(u2, {
      listingId: off1.listing.id,
      counterListingId: need2.listing.id,
      message: 'Let us trade TS help cleanly!'
    });
    assert.equal(okProp.ok, true);
    assert.equal(respondSkillExchangeMatch(u1, okProp.match.id, 'accept').ok, true);
    const halfDone = respondSkillExchangeMatch(u2, okProp.match.id, 'complete', { summary: 'Done from initiator side' });
    assert.equal(halfDone.ok, true);
    assert.equal(halfDone.match.status, 'accepted', 'One-sided complete must stay accepted until counterparty confirms');
    const fullDone = respondSkillExchangeMatch(u1, okProp.match.id, 'complete', {});
    assert.equal(fullDone.ok, true);
    assert.equal(fullDone.match.status, 'completed');
    pass('Skill Exchange validates counter-listing ownership/kind and requires dual-party completion confirmation');

    // 7. Relay challenge expiry & fork quota
    const ch = createRelayChallenge(u1, {
      title: 'Expired Relay Test',
      description: 'Testing expiration enforcement cleanly.',
      durationDays: 1
    });
    assert.equal(ch.ok, true);
    const dbe = getDatabase();
    const targetCh = dbe.relayChallenges.find((c) => c.id === ch.challenge.id);
    targetCh.createdAt = new Date(Date.now() - 5 * 86_400_000).toISOString();
    saveDatabase(dbe);
    const expSub = submitRelayResult(u2, ch.challenge.id, { summary: 'Trying to submit late result after expiry.' });
    assert.equal(expSub.ok, false);
    const fork1 = forkRelayChallenge(u1, ch.challenge.id);
    assert.equal(fork1.ok, true, 'Second challenge/fork within monthly limit (2/2) should succeed');
    const forkBlocked = forkRelayChallenge(u1, ch.challenge.id);
    assert.equal(forkBlocked.ok, false);
    assert.equal(forkBlocked.status, 429, 'Third challenge/fork must enforce monthly challenge quota');
    pass('Relay challenge rejects expired submissions and enforces monthly quota on fork/remix');

    // 8. Feedback & Idea private defaults + link ownership + private fork blocked
    const privProj = createOpenProject(u1, { title: 'Secret Draft Project', scope: 'personal' });
    assert.equal(privProj.ok, true);
    const badFbLink = createFeedbackRequest(u2, {
      title: 'Trying private link',
      question: 'Can I link another user private project?',
      linkedProjectId: privProj.project.id
    });
    assert.equal(badFbLink.ok, false);
    const privFb = createFeedbackRequest(u1, {
      title: 'Private Feedback Draft',
      question: 'Should this stay private by default?'
    });
    assert.equal(privFb.ok, true);
    assert.equal(privFb.request.scope, 'personal');
    assert.equal(privFb.request.visibility, 'private');

    const privIdea = createIdeaEntry(u1, {
      title: 'Private Idea Note',
      body: 'Keeping this idea private until ready to share.'
    });
    assert.equal(privIdea.ok, true);
    assert.equal(privIdea.idea.scope, 'personal');
    assert.equal(privIdea.idea.visibility, 'private');
    assert.equal(contributeToIdea(u2, privIdea.idea.id, { kind: 'refinement', body: 'Trying to contribute' }).status, 403);
    assert.equal(forkIdeaEntry(u2, privIdea.idea.id).status, 403);
    assert.equal(convertIdeaToProject(u2, privIdea.idea.id).status, 403);
    pass('Feedback & Ideas default private, validate linked resource ownership, and block non-owner fork/contribute/convert');

    // 9. Public route bot view filtering, share click dedup, and signed guest cookie
    const pubRoom = createOpenRoom(u1, {
      type: 'quick_vote',
      title: 'Public Bot Filter Room',
      question: 'Which option wins?',
      scope: 'public',
      options: ['Option Alpha', 'Option Beta']
    });
    assert.equal(pubRoom.ok, true);
    const rId = pubRoom.room.id;
    const optId = pubRoom.room.options[0].id;

    const botGet = await publicGrowthGet(
      new NextRequest(`http://localhost/api/public/growth/room/${rId}`, {
        headers: { 'user-agent': 'TelegramBot (like TwitterBot)' }
      }),
      { params: Promise.resolve({ type: 'room', id: rId }) }
    );
    assert.equal(botGet.status, 200);
    assert.equal(getPublicRoomView(rId, { trackView: false }).viewCount, 0);

    const prefetchGet = await publicGrowthGet(
      new NextRequest(`http://localhost/api/public/growth/room/${rId}`, {
        headers: { 'user-agent': 'Mozilla/5.0', purpose: 'prefetch' }
      }),
      { params: Promise.resolve({ type: 'room', id: rId }) }
    );
    assert.equal(prefetchGet.status, 200);
    assert.equal(getPublicRoomView(rId, { trackView: false }).viewCount, 0);

    const share1 = await publicGrowthPost(
      new NextRequest(`http://localhost/api/public/growth/room/${rId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.55' },
        body: JSON.stringify({ action: 'share' })
      }),
      { params: Promise.resolve({ type: 'room', id: rId }) }
    );
    const share1Json = await share1.json();
    assert.equal(share1Json.success, true);
    assert.equal(share1Json.shareClicks, 1);

    const share2 = await publicGrowthPost(
      new NextRequest(`http://localhost/api/public/growth/room/${rId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.55' },
        body: JSON.stringify({ action: 'share' })
      }),
      { params: Promise.resolve({ type: 'room', id: rId }) }
    );
    const share2Json = await share2.json();
    assert.equal(share2Json.success, true);
    assert.equal(share2Json.deduplicated, true);
    assert.equal(getDatabase().openRooms.find((r) => r.id === rId).shareClicks, 1);

    const vote1 = await publicGrowthPost(
      new NextRequest(`http://localhost/api/public/growth/room/${rId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.88', 'user-agent': 'BrowserA' },
        body: JSON.stringify({ action: 'vote', optionId: optId })
      }),
      { params: Promise.resolve({ type: 'room', id: rId }) }
    );
    assert.equal(vote1.status, 200);
    const setCookie = vote1.headers.get('set-cookie') || '';
    const matchCookie = setCookie.match(/cos_guest_voter=([^;]+)/);
    assert.ok(matchCookie && matchCookie[1].includes('.'), 'Guest cookie must be HMAC-signed nonce.sig format');

    const vote2 = await publicGrowthPost(
      new NextRequest(`http://localhost/api/public/growth/room/${rId}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.88',
          'user-agent': 'BrowserA',
          cookie: `cos_guest_voter=${matchCookie[1]}`
        },
        body: JSON.stringify({ action: 'vote', optionId: optId })
      }),
      { params: Promise.resolve({ type: 'room', id: rId }) }
    );
    assert.equal(vote2.status, 409, 'Repeat vote with same signed guest cookie must be rejected');
    pass('Public growth route skips bot/prefetch views, deduplicates share clicks, and signs opaque guest voter cookies');

    // 10. Billing GET preview returns empty checkoutUrl (no fallback leak) when Whop API key missing
    const savedApiKey = process.env.WHOP_COMPANY_API_KEY;
    const savedAltKey = process.env.WHOP_API_KEY;
    try {
      delete process.env.WHOP_COMPANY_API_KEY;
      delete process.env.WHOP_API_KEY;
      const previewRes = await billingSubscriptionGet(
        new NextRequest('http://localhost/api/billing/subscription?communityId=comm_preview'),
        { env: {} }
      );
      assert.equal(previewRes.status, 200);
      const previewJson = await previewRes.json();
      assert.equal(previewJson.checkout.pricingStatus, 'unavailable');
      assert.equal(previewJson.checkout.checkoutUrl, '');
      assert.equal(previewJson.pricing.priceMonthlyUsd, null);
    } finally {
      if (savedApiKey !== undefined) process.env.WHOP_COMPANY_API_KEY = savedApiKey;
      if (savedAltKey !== undefined) process.env.WHOP_API_KEY = savedAltKey;
    }
    pass('GET /api/billing/subscription returns empty checkoutUrl (no fallback URL) when pricing is unavailable');

    // 11. Historical paid amount is NEVER substituted with advertised Pro price
    const dbHist = getDatabase();
    dbHist.subscriptions = (dbHist.subscriptions || []).filter((s) => s.id !== 'sub_fa_hist_zero');
    dbHist.subscriptions.push({
      id: 'sub_fa_hist_zero',
      communityId: commA,
      scopeKey: `community:${commA}`,
      scopePlatform: 'community',
      tier: 'pro',
      status: 'active',
      provider: 'whop',
      currentPeriodStart: nowIso,
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
      amountUsd: undefined,
      currency: '',
      billingInterval: 'month',
      createdAt: nowIso,
      updatedAt: nowIso
    });
    saveDatabase(dbHist);
    const targetsWithAdv = getBillingTargetsForOwner(u1, 99, 'EUR');
    const commATarget = targetsWithAdv.find((t) => t.scopeKey === `community:${commA}`);
    assert.ok(commATarget);
    assert.equal(commATarget.priceMonthlyUsd, null, 'Missing historical amountUsd must remain null, never advertised $99');
    assert.equal(commATarget.lastPaymentAmountUsd, null, 'Missing historical Pro lastPaymentAmountUsd must remain null, never $0');
    assert.equal(commATarget.currency, '', 'Missing historical Pro currency must remain empty, never stamped with advertised EUR');
    assert.equal(commATarget.advertisedAmount, 99);
    pass('getBillingTargetsForOwner keeps missing historical paid amount & currency null/empty instead of substituting advertised price');

    // 12. Draft / pending_payment workspaces do not inflate active Free count
    const dbDraft = getDatabase();
    const commDraft = 'comm_fa_draft';
    dbDraft.communities = (dbDraft.communities || []).filter((c) => c.id !== commDraft);
    dbDraft.communities.push({
      id: commDraft,
      ownerId: u1,
      name: 'FA Draft Workspace',
      slug: 'fa-draft',
      description: 'Pending payment draft',
      language: 'en',
      visibility: 'private',
      createdAt: nowIso
    });
    dbDraft.subscriptions = (dbDraft.subscriptions || []).filter((s) => s.id !== 'sub_fa_draft');
    dbDraft.subscriptions.push({
      id: 'sub_fa_draft',
      communityId: commDraft,
      scopeKey: `community:${commDraft}`,
      scopePlatform: 'community',
      tier: 'free',
      status: 'pending_payment',
      provider: 'whop',
      currentPeriodStart: nowIso,
      currentPeriodEnd: nowIso,
      cancelAtPeriodEnd: false,
      amountUsd: 0,
      currency: '',
      billingInterval: 'unknown',
      createdAt: nowIso,
      updatedAt: nowIso
    });
    saveDatabase(dbDraft);
    const counts = countOwnerFreeWorkspaces(u1);
    assert.equal(counts.freeScopeKeys.includes(`community:${commDraft}`), false, 'pending_payment draft must not count as active Free workspace');
    pass('Draft/pending_payment workspaces are excluded from active Free workspace count');

    // 13. Static check: zero hardcoded WHOP_PRO_CHECKOUT_URL leaks in app/ or components/
    const dataRouteSrc = fs.readFileSync('app/api/data/route.ts', 'utf8');
    const pricingUiSrc = fs.readFileSync('components/PricingPlansSection.tsx', 'utf8');
    const billingRouteSrc = fs.readFileSync('app/api/billing/subscription/route.ts', 'utf8');
    assert.equal(dataRouteSrc.includes('WHOP_PRO_CHECKOUT_URL'), false);
    assert.equal(pricingUiSrc.includes('WHOP_PRO_CHECKOUT_URL'), false);
    assert.equal(billingRouteSrc.includes('getWhopCheckoutUrl'), false);
    pass('No hardcoded WHOP_PRO_CHECKOUT_URL or getWhopCheckoutUrl fallback leaks in API routes or Pricing UI');

    // 14. forkOpenProject enforces active_open_projects quota (max 3)
    const uFork = 'usr_fa_fork_cap';
    const dbf = getDatabase();
    dbf.users = (dbf.users || []).filter((u) => u.id !== uFork);
    dbf.users.push({ id: uFork, name: 'Fork User', email: 'fork@test.local', platformRole: 'user', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} });
    saveDatabase(dbf);
    const pubSrcProj = createOpenProject(u2, { title: 'Public Source To Fork', scope: 'public' });
    assert.equal(pubSrcProj.ok, true);
    assert.equal(forkOpenProject(uFork, pubSrcProj.project.id).ok, true);
    assert.equal(forkOpenProject(uFork, pubSrcProj.project.id).ok, true);
    assert.equal(forkOpenProject(uFork, pubSrcProj.project.id).ok, true);
    const forkOver = forkOpenProject(uFork, pubSrcProj.project.id);
    assert.equal(forkOver.ok, false);
    assert.equal(forkOver.status, 429);
    pass('forkOpenProject enforces active_open_projects quota (returns 429 on 4th active project)');

    // 15. joinRelayChallenge rejects expired/closed, addFeedbackResponse enforces privacy & dedup, exchange portfolio defaults private
    const expJoin = joinRelayChallenge(u3, ch.challenge.id);
    assert.equal(expJoin.ok, false);
    assert.equal(expJoin.status, 400);

    const privFbResp = addFeedbackResponse(u2, privFb.request.id, { body: 'Trying to respond to someone else private feedback.' });
    assert.equal(privFbResp.ok, false);
    assert.equal(privFbResp.status, 403);
    const pubFb = createFeedbackRequest(u1, { title: 'Public FB Dedup', question: 'Review this layout?', visibility: 'public' });
    assert.equal(pubFb.ok, true);
    assert.equal(addFeedbackResponse(u2, pubFb.request.id, { body: 'Clear hierarchy and solid typography.' }).ok, true);
    const dupFb = addFeedbackResponse(u2, pubFb.request.id, { body: 'Clear hierarchy and solid typography.' });
    assert.equal(dupFb.ok, false);
    assert.equal(dupFb.status, 409);

    const uExA = 'usr_fa_exa';
    const uExB = 'usr_fa_exb';
    const dbEx = getDatabase();
    dbEx.users = (dbEx.users || []).filter((u) => ![uExA, uExB].includes(u.id));
    dbEx.users.push(
      { id: uExA, name: 'EX A', email: 'exa@test.local', platformRole: 'user', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} },
      { id: uExB, name: 'EX B', email: 'exb@test.local', platformRole: 'user', createdAt: nowIso, identities: {}, passport: { skills: [] }, privacy: {} }
    );
    saveDatabase(dbEx);
    const exOff = createSkillExchangeListing(uExA, { kind: 'offer', title: 'Offer SQL Review', description: 'Deep SQL schema audit help.', skills: ['sql'] });
    assert.equal(exOff.ok, true);
    const exProp = proposeSkillExchange(uExB, { listingId: exOff.listing.id, message: 'Let us collaborate on SQL indexing.' });
    assert.equal(exProp.ok, true);
    assert.equal(respondSkillExchangeMatch(uExA, exProp.match.id, 'accept').ok, true);
    assert.equal(respondSkillExchangeMatch(uExB, exProp.match.id, 'complete', { summary: 'Initiator confirmed' }).ok, true);
    const dualDone = respondSkillExchangeMatch(uExA, exProp.match.id, 'complete', { summary: 'Recipient confirmed', addToPortfolio: true });
    assert.equal(dualDone.ok, true);
    const addedPf = getDatabase().portfolioItems.find((p) => p.id === dualDone.match.recipientPortfolioItemId);
    assert.ok(addedPf);
    assert.equal(addedPf.isPublic, false, 'Exchange portfolio item must default private');
    pass('joinRelayChallenge blocks expired challenges, feedback enforces privacy & dedup, exchange portfolio defaults private');

    // 16. Personal storage separates external links (0 bytes) and fails closed (503) for unconfigured binary upload
    const prevBucket = process.env.SUPABASE_STORAGE_BUCKET;
    try {
      delete process.env.SUPABASE_STORAGE_BUCKET;
      const extRes = registerPersonalFileMeta(u1, {
        fileName: 'Design Spec',
        url: 'https://example.com/spec.pdf',
        sizeBytes: 9_999_999,
        kind: 'external_link'
      });
      assert.equal(extRes.ok, true);
      assert.equal(extRes.file.sizeBytes, 0);
      assert.equal(extRes.file.kind, 'external_link');
      assert.equal(extRes.storage.used, 0);

      const binRes = registerPersonalFileMeta(u1, {
        fileName: 'archive.zip',
        sizeBytes: 1024,
        kind: 'uploaded_file'
      });
      assert.equal(binRes.ok, false);
      assert.equal(binRes.status, 503);
      assert.equal(binRes.code, 'storage_not_configured');

      const snap = getPersonalEconomySnapshot(u1);
      assert.equal(snap.storageBackendConfigured, false);
    } finally {
      if (prevBucket !== undefined) process.env.SUPABASE_STORAGE_BUCKET = prevBucket;
    }
    pass('Personal file storage excludes external links from quota and returns 503 without storage backend');

    // 17. Forward migration 20261226 & supabase.ts multi-scope sync check
    const migSql = fs.readFileSync('supabase/migrations/20261226_multi_scope_subscriptions_sync.sql', 'utf8');
    assert.equal(/DROP\s+TABLE/i.test(migSql), false, 'Migration must never DROP TABLE');
    assert.ok(migSql.includes('idx_subscriptions_community_scope_unique'));
    assert.ok(migSql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(migSql.includes('provider_refund_id'));
    assert.ok(migSql.includes('paid_amount_minor_units'));
    const sbSrc = fs.readFileSync('lib/db/supabase.ts', 'utf8');
    assert.equal(sbSrc.includes('const byCommunity = new Map'), false, 'supabase.ts must not collapse subscriptions to byCommunity');
    assert.ok(sbSrc.includes('provider_refund_id: e.providerRefundId'));
    assert.ok(sbSrc.includes('invalidated_reason: p.invalidatedReason'));
    pass('Migration 20261226 is non-destructive composite-indexed and supabase.ts syncs all scoped billing & webhook fields');

    console.log(`\nALL ${passed}/${passed} FORENSIC AUDIT REPAIR CHECKS PASSED`);
  } finally {
    if (backup !== null) {
      fs.writeFileSync(DB_PATH, backup);
    }
  }
}

run().catch((err) => {
  console.error('FORENSIC VERIFICATION FAILED:', err);
  process.exit(1);
});
