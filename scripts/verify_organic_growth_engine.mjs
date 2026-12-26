import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

import { getDatabase, saveDatabase } from '../lib/db/store.ts';
import {
  savePersonalPreferences,
  getPersonalPreferences,
  createOpenProject,
  updateOpenProject,
  forkOpenProject,
  promoteProjectToPortfolio,
  createOpenRoom,
  voteInOpenRoom,
  respondInOpenRoom,
  promoteRoomToProject,
  getPublicRoomView,
  submitSkillProof,
  reviewSkillProof,
  promoteProofToPortfolio,
  createSkillExchangeListing,
  findSkillExchangeMatches,
  proposeSkillExchange,
  respondSkillExchangeMatch,
  createRelayChallenge,
  joinRelayChallenge,
  submitRelayResult,
  forkRelayChallenge,
  createFeedbackRequest,
  addFeedbackResponse,
  manageFeedbackRequest,
  createIdeaEntry,
  contributeToIdea,
  forkIdeaEntry,
  convertIdeaToProject,
  startFocusSprint,
  joinFocusSprint,
  completeFocusSprint,
  createOwnerIntegrationProposal,
  buildMyNextMoves,
  buildDiscoveryRadar,
  computeGrowthMetrics,
  getPublicProjectView,
  getPublicRelayView,
  getPublicExchangeView,
  getPublicFeedbackView,
  getPublicIdeaView,
  getPublicProofView,
  promoteProjectToChallenge,
  replyFeedbackClarification,
  trackRoomShareClick,
  recordRoomReferralSignup,
  getOwnerProposalByCode,
  getPublicDiscoveryCatalog
} from '../lib/services/growthEngineService.ts';
import { buildPublicWeeklyRecapData } from '../lib/services/publicDiscoveryService.ts';

const dbPath = path.resolve(process.cwd(), 'data/community_os_db.json');
const backupExists = fs.existsSync(dbPath);
const backupContent = backupExists ? fs.readFileSync(dbPath, 'utf8') : null;

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

try {
  const db = getDatabase();
  // Ensure two distinct test users with zero community dependency
  const u1 = 'usr_growth_test_alpha';
  const u2 = 'usr_growth_test_beta';
  const now = new Date().toISOString();
  const baseUser = (id, name, email) => ({
    id,
    name,
    email,
    avatar: '',
    bio: '',
    skills: [],
    interests: [],
    preferredLanguage: 'ar',
    theme: 'dark',
    role: 'member',
    createdAt: now,
    passport: {
      isPublic: true,
      displayName: name,
      biography: '',
      skills: [],
      badges: []
    },
    privacy: {
      allowDiscovery: true,
      showBio: true,
      showPortfolio: true,
      showSkills: true,
      showCommunities: true,
      showRecap: true
    }
  });
  db.users = db.users.filter((u) => u.id !== u1 && u.id !== u2);
  db.users.push(baseUser(u1, 'Alpha Builder', 'alpha@growth.test'));
  db.users.push(baseUser(u2, 'Beta Reviewer', 'beta@growth.test'));
  saveDatabase(db);

  ok('1. Personal Onboarding works with zero community', () => {
    const prefs = savePersonalPreferences(u1, {
      intents: ['build', 'learn'],
      interests: ['typescript', 'design'],
      targetSkills: ['UI Architecture'],
      timeBudget: 15,
      hiddenDiscoveryCategories: ['resources'],
      markOnboardingComplete: true
    });
    assert.deepEqual(prefs.intents, ['build', 'learn']);
    assert.equal(prefs.timeBudget, 15);
    assert.ok(prefs.onboardingCompletedAt);
    assert.deepEqual(getPersonalPreferences(u1).hiddenDiscoveryCategories, ['resources']);
  });

  let roomId = '';
  ok('2. Open Rooms: create, public view, guest vote, duplicate vote blocked (409), respond, promote', () => {
    const created = createOpenRoom(u1, {
      type: 'help_decide',
      scope: 'public',
      title: 'Pick Logo Direction',
      question: 'Which layout communicates trust faster?',
      options: [{ label: 'Minimal Wordmark' }, { label: 'Geometric Icon' }],
      allowGuestVote: true,
      allowGuestComment: true
    });
    assert.equal(created.ok, true);
    roomId = created.room.id;

    const pub = getPublicRoomView(roomId);
    assert.ok(pub);
    assert.equal(pub.title, 'Pick Logo Direction');

    const optId = created.room.options[0].id;
    const v1 = voteInOpenRoom(roomId, { optionId: optId, guestToken: 'guest_tok_1234567890' });
    assert.equal(v1.ok, true);

    const dup = voteInOpenRoom(roomId, { optionId: optId, guestToken: 'guest_tok_1234567890' });
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 409);

    const resp = respondInOpenRoom(roomId, {
      guestName: 'Visitor One',
      body: 'Minimal Wordmark feels clearer on mobile.',
      kind: 'feedback'
    });
    assert.equal(resp.ok, true);

    const promoted = promoteRoomToProject(u1, roomId);
    assert.equal(promoted.ok, true);
    assert.equal(promoted.project.sourceRoomId, roomId);
  });

  let publicProjId = '';
  ok('3. Open Projects: private fork blocked (403), public fork with credit, step toggle, portfolio', () => {
    const priv = createOpenProject(u1, {
      scope: 'personal',
      title: 'Secret Personal Draft',
      steps: ['Step A']
    });
    assert.equal(priv.ok, true);
    const privFork = forkOpenProject(u2, priv.project.id);
    assert.equal(privFork.ok, false);
    assert.equal(privFork.status, 403);

    const pub = createOpenProject(u1, {
      scope: 'public',
      title: 'Open Arabic UI Kit',
      goal: 'Ship accessible RTL components',
      tags: ['rtl', 'design'],
      steps: ['Audit tokens', 'Build cards']
    });
    assert.equal(pub.ok, true);
    publicProjId = pub.project.id;

    const pubView = getPublicProjectView(publicProjId);
    assert.ok(pubView);

    const upd = updateOpenProject(u1, publicProjId, {
      toggleStepId: pub.project.steps[0].id,
      progressNote: 'Completed token audit'
    });
    assert.equal(upd.ok, true);
    assert.equal(upd.project.steps[0].done, true);

    const forked = forkOpenProject(u2, publicProjId);
    assert.equal(forked.ok, true);
    assert.equal(forked.project.originalAuthorId, u1);
    assert.equal(forked.project.parentProjectId, publicProjId);

    const pf = promoteProjectToPortfolio(u1, publicProjId);
    assert.equal(pf.ok, true);
  });

  let proofId = '';
  ok('4. Skill Proof Lab: honest 4-stage progression, self-review blocked, 2nd verifying review -> verified', () => {
    const selfOnly = submitSkillProof(u1, {
      domain: 'coding',
      skillName: 'TypeScript',
      title: 'Self declared note',
      explanation: 'I build full-stack apps'
    });
    assert.equal(selfOnly.ok, true);
    assert.equal(selfOnly.proof.status, 'self_declared');

    const withEv = submitSkillProof(u1, {
      domain: 'design',
      skillName: 'RTL UX',
      title: 'Mobile Onboarding Fix',
      evidenceUrl: 'https://example.com/onboarding-case',
      explanation: 'Reduced cognitive load from 4 actions to 1 clear CTA.',
      isPublic: true
    });
    assert.equal(withEv.ok, true);
    assert.equal(withEv.proof.status, 'evidence_submitted');
    proofId = withEv.proof.id;

    const selfRev = reviewSkillProof(u1, proofId, { rating: 5, feedback: 'Great', recommendsVerify: true });
    assert.equal(selfRev.ok, false);
    assert.equal(selfRev.status, 400);

    const r1 = reviewSkillProof(u2, proofId, { rating: 5, feedback: 'Clear hierarchy', recommendsVerify: true });
    assert.equal(r1.ok, true);
    assert.equal(r1.proof.status, 'peer_reviewed');

    // Arbitrary peer reviewer #2 MUST NOT auto-verify (anti-collusion rule)
    const u3 = 'usr_growth_test_gamma';
    const dbi = getDatabase();
    dbi.users = dbi.users.filter((u) => u.id !== u3);
    dbi.users.push({ ...dbi.users.find((u) => u.id === u2), id: u3, name: 'Gamma Peer', email: 'gamma@growth.test', platformRole: 'user' });
    saveDatabase(dbi);

    const r2 = reviewSkillProof(u3, proofId, { rating: 5, feedback: 'Verified RTL spacing', recommendsVerify: true });
    assert.equal(r2.ok, true);
    assert.equal(r2.proof.status, 'peer_reviewed');

    // Only platform_admin recommending verification promotes to verified
    const uAdmin = 'usr_growth_test_admin';
    const dba = getDatabase();
    dba.users = dba.users.filter((u) => u.id !== uAdmin);
    dba.users.push({ ...dba.users.find((u) => u.id === u2), id: uAdmin, name: 'Platform Reviewer', email: 'admin@growth.test', platformRole: 'platform_admin' });
    saveDatabase(dba);

    const rAdmin = reviewSkillProof(uAdmin, proofId, { rating: 5, feedback: 'Evidence independently verified', recommendsVerify: true });
    assert.equal(rAdmin.ok, true);
    assert.equal(rAdmin.proof.status, 'verified');
    assert.ok(getPublicProofView(proofId));

    const pf = promoteProofToPortfolio(u1, proofId);
    assert.equal(pf.ok, true);
  });

  ok('5. Skill Exchange: offer & need matching, mutual consent, completion outcome', () => {
    const offer = createSkillExchangeListing(u1, {
      kind: 'offer',
      title: 'TypeScript Code Review',
      description: 'Offering focused 20-minute TypeScript and Next.js code reviews.',
      skills: ['typescript', 'nextjs'],
      helpType: 'review',
      availability: 'Weekends'
    });
    const need = createSkillExchangeListing(u2, {
      kind: 'need',
      title: 'Need Next.js API Audit',
      description: 'Looking for someone to audit my Next.js API routes and types.',
      skills: ['nextjs', 'typescript'],
      helpType: 'review',
      availability: 'Evenings'
    });
    assert.equal(offer.ok, true);
    assert.equal(need.ok, true);
    assert.ok(getPublicExchangeView(offer.listing.id));

    const matches = findSkillExchangeMatches(offer.listing.id);
    assert.ok(matches.length >= 1 && matches[0].listing.id === need.listing.id);

    const prop = proposeSkillExchange(u2, {
      listingId: offer.listing.id,
      counterListingId: need.listing.id,
      message: 'Would love a 20 min API review'
    });
    assert.equal(prop.ok, true);

    const accepted = respondSkillExchangeMatch(u1, prop.match.id, 'accept');
    assert.equal(accepted.ok, true);
    assert.equal(accepted.match.status, 'accepted');
    assert.ok(accepted.match.mutualConsentAt);

    const doneFirst = respondSkillExchangeMatch(u2, prop.match.id, 'complete', {
      summary: 'Reviewed 3 endpoints and improved validation.',
      outcomeUrl: 'https://example.com/pr/1'
    });
    assert.equal(doneFirst.ok, true);
    assert.equal(doneFirst.match.status, 'accepted');
    const doneBoth = respondSkillExchangeMatch(u1, prop.match.id, 'complete', {});
    assert.equal(doneBoth.ok, true);
    assert.equal(doneBoth.match.status, 'completed');
  });

  ok('6. Challenge Relay: create, join, submit w/ Skill Proof promotion, fork/remix attribution', () => {
    const ch = createRelayChallenge(u1, {
      scope: 'public',
      title: '48h Micro-Tool Sprint',
      description: 'Ship a tiny useful utility in 48 hours',
      category: 'creative',
      difficulty: 'medium',
      skillTags: ['typescript']
    });
    assert.equal(ch.ok, true);
    assert.ok(getPublicRelayView(ch.challenge.id));

    const joined = joinRelayChallenge(u2, ch.challenge.id);
    assert.equal(joined.ok, true);

    const sub = submitRelayResult(u2, ch.challenge.id, {
      summary: 'Built a tiny RTL contrast checker',
      evidenceUrl: 'https://example.com/contrast',
      promoteToSkillProof: true
    });
    assert.equal(sub.ok, true);
    assert.ok(sub.proofId);

    const forked = forkRelayChallenge(u2, ch.challenge.id);
    assert.equal(forked.ok, true);
    assert.equal(forked.challenge.originalAuthorId, u1);
    assert.equal(forked.challenge.parentChallengeId, ch.challenge.id);
  });

  ok('7. Feedback Link: create, respond, mark best, close', () => {
    const fb = createFeedbackRequest(u1, {
      scope: 'public',
      title: 'Landing Headline Check',
      question: 'Is the Free-for-Members promise obvious in 5 seconds?',
      workUrl: 'https://example.com/landing'
    });
    assert.equal(fb.ok, true);
    assert.ok(getPublicFeedbackView(fb.request.id));

    const r = addFeedbackResponse(u2, fb.request.id, {
      body: 'Yes, make the Zero-Community line slightly larger.',
      rating: 4
    });
    assert.equal(r.ok, true);
    const respId = r.request.responses[0].id;

    const best = manageFeedbackRequest(u1, fb.request.id, { markBestResponseId: respId, close: true });
    assert.equal(best.ok, true);
    assert.equal(best.request.responses[0].isBest, true);
    assert.equal(best.request.status, 'closed');
  });

  ok('8. Idea Garden: create, contribute lineage, fork w/ credit, convert to Open Project', () => {
    const idea = createIdeaEntry(u1, {
      scope: 'public',
      kind: 'idea',
      title: 'Async Study Rooms',
      body: 'Lightweight 25-minute silent sprints without webcams',
      interests: ['focus', 'learning'],
      seekingCollaborators: true
    });
    assert.equal(idea.ok, true);
    assert.ok(getPublicIdeaView(idea.idea.id));

    const contrib = contributeToIdea(u2, idea.idea.id, {
      kind: 'refinement',
      body: 'Add end-of-session 1-line outcome note.'
    });
    assert.equal(contrib.ok, true);
    assert.equal(contrib.idea.lineage.length, 1);

    const forked = forkIdeaEntry(u2, idea.idea.id);
    assert.equal(forked.ok, true);
    assert.equal(forked.idea.originalAuthorId, u1);

    const u1Active = (getDatabase().openProjects || []).find(
      (p) => p.ownerId === u1 && (p.status === 'active' || p.status === 'seeking_help')
    );
    if (u1Active) {
      updateOpenProject(u1, u1Active.id, { status: 'archived' });
    }
    const conv = convertIdeaToProject(u1, idea.idea.id);
    assert.equal(conv.ok, true);
    assert.equal(conv.project.sourceIdeaId, idea.idea.id);
  });

  ok('9. Focus Sprints, My Next Move, Discovery Radar, Weekly Story, Owner Proposal & Metrics', () => {
    const sp = startFocusSprint(u1, {
      scope: 'public',
      title: 'Finish API tests',
      durationMinutes: 25
    });
    assert.equal(sp.ok, true);
    assert.equal(joinFocusSprint(u2, sp.sprint.id).ok, true);
    assert.equal(completeFocusSprint(u1, sp.sprint.id, 'All tests green!').ok, true);

    const moves = buildMyNextMoves(u1, 15);
    assert.ok(moves.length >= 1);
    assert.ok(moves.every((m) => typeof m.reason === 'string' && m.reason.length > 0));

    const radar = buildDiscoveryRadar(u1);
    assert.deepEqual(radar.resources, []); // hidden category honored

    const prop = createOwnerIntegrationProposal(u1, {
      groupName: 'Arab Builders Hub',
      platform: 'telegram',
      note: 'Would love open rooms and weekly recaps'
    });
    assert.equal(prop.ok, true);
    assert.ok(prop.proposal.proposalCode);

    const recap = buildPublicWeeklyRecapData(getDatabase(), u1, 'http://localhost:3000', { isSelf: true });
    assert.ok(recap);
    assert.ok((recap.metrics.openProjectsProgressed ?? 0) >= 1);
    assert.ok((recap.metrics.skillProofsSubmitted ?? 0) >= 1);
    assert.ok((recap.metrics.focusSprintsCompleted ?? 0) >= 1);

    const metrics = computeGrowthMetrics();
    assert.ok(metrics.weeklyValueProducers >= 2);
    assert.ok(metrics.openRoomsActive >= 1);
    assert.ok(metrics.projectsStarted >= 1);
    assert.ok(metrics.proofsSubmitted >= 1);
    assert.ok(metrics.totalForksAndRemixes >= 3);
    assert.ok(metrics.skillExchangesCompleted >= 1);
    assert.ok(metrics.focusSprintsCompleted >= 1);
  });

  ok('10. Cross-module bridges: Project->Challenge, Feedback clarification, Room attribution, Owner Proposal preview, Public /discover catalog', () => {
    const chFromProj = promoteProjectToChallenge(u1, publicProjId);
    assert.equal(chFromProj.ok, true);
    assert.equal(chFromProj.challenge.sourceProjectId, publicProjId);

    const fb2 = createFeedbackRequest(u1, {
      scope: 'public',
      title: 'Clarification Loop Test',
      question: 'Which headline reads better for Arabic devs?'
    });
    assert.equal(fb2.ok, true);
    const resp2 = addFeedbackResponse(u2, fb2.request.id, { body: 'Option B feels sharper and more natural.', rating: 5 });
    assert.equal(resp2.ok, true);
    const rId = resp2.request.responses[0].id;
    const asked = manageFeedbackRequest(u1, fb2.request.id, { askClarification: { responseId: rId, text: 'Why Option B specifically?' } });
    assert.equal(asked.ok, true);
    const wrongReply = replyFeedbackClarification(u1, fb2.request.id, rId, 'Spoofed reply');
    assert.equal(wrongReply.ok, false);
    assert.equal(wrongReply.status, 403);
    const goodReply = replyFeedbackClarification(u2, fb2.request.id, rId, 'It puts the value verb first in RTL.');
    assert.equal(goodReply.ok, true);
    assert.equal(goodReply.request.responses[0].clarificationReply, 'It puts the value verb first in RTL.');

    const shareRes = trackRoomShareClick(roomId);
    assert.equal(shareRes.ok, true);
    assert.ok((shareRes.shareClicks ?? 0) >= 1);
    assert.equal(recordRoomReferralSignup(roomId, u1), false); // self-referral blocked
    assert.equal(recordRoomReferralSignup(roomId, u2, u1), true);

    const p2 = createOwnerIntegrationProposal(u1, { groupName: 'Builders TG', platform: 'telegram' });
    assert.equal(p2.ok, true);
    const preview = getOwnerProposalByCode(p2.proposal.proposalCode);
    assert.ok(preview);
    assert.equal(preview.status, 'viewed');
    assert.equal(preview.proposerUserId, ''); // private ID stripped

    const catalog = getPublicDiscoveryCatalog();
    assert.ok(catalog.rooms.length >= 1);
    assert.ok(catalog.projects.length >= 1);
    assert.ok(catalog.challenges.length >= 1);
    assert.ok(catalog.ideas.length >= 1);
    assert.ok(catalog.proofs.length >= 1);
  });

  console.log(`\nALL ${passed}/${passed} ORGANIC GROWTH ENGINE TESTS PASSED!`);
} finally {
  if (backupExists && backupContent !== null) {
    fs.writeFileSync(dbPath, backupContent, 'utf8');
  } else if (!backupExists && fs.existsSync(dbPath)) {
    fs.unlinkSync(dbPath);
  }
  console.log('Database restored cleanly.');
}
