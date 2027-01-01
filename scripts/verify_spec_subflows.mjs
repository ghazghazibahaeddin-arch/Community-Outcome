// Verification script for ALL 7 newly implemented Master Spec sub-flows
import { getDatabase, saveDatabase } from '../lib/db/store';
import {
  createOpenProject,
  updateOpenProject,
  getPublicProjectView,
  createOpenRoom,
  voteInOpenRoom,
  updateOpenRoomStatus,
  getPublicRoomView,
  submitSkillProof,
  reviewSkillProof,
  createSkillExchangeListing,
  proposeSkillExchange,
  respondSkillExchangeMatch,
  createRelayChallenge,
  joinRelayChallenge,
  submitRelayResult,
  closeRelayChallenge,
  reviewRelaySubmission,
  createIdeaEntry,
  contributeToIdea,
  updateIdeaStatus,
  convertIdeaToProject
} from '../lib/services/growthEngineService';
import {
  recordMemberSmallWin,
  buildCommunityExperienceState
} from '../lib/services/experienceService';

let passed = 0;
let failed = 0;

function assert(name, cond, detail = '') {
  if (cond) {
    console.log(`PASS: ${name}`);
    passed++;
  } else {
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

const db = getDatabase();
const snapshot = JSON.parse(JSON.stringify(db));
const users = db.users || [];
if (users.length < 2) {
  console.error('Need at least 2 seeded users in DB');
  process.exit(1);
}
const owner = users[0];
const peer = users.find((u) => u.id !== owner.id && u.platformRole !== 'platform_admin') || users[1];
const comm = (db.communities || [])[0];
if (!comm) {
  console.error('Need at least 1 seeded community in DB');
  process.exit(1);
}

try {

// ---------------------------------------------------------------------------
// 1. Open Projects: draft hidden from public -> active -> paused -> link -> collaborator -> step toggle -> completed -> archived
// ---------------------------------------------------------------------------
const draftProj = createOpenProject(owner.id, {
  title: 'Draft Verification Project',
  summary: 'Testing full Open Project lifecycle',
  scope: 'public',
  status: 'draft',
  steps: [{ title: 'Initial step' }]
});
assert('Open Project created as draft', draftProj.ok && draftProj.project.status === 'draft');
if (draftProj.ok) {
  const pid = draftProj.project.id;
  assert('Draft project hidden from getPublicProjectView', getPublicProjectView(pid, { trackView: false }) === null);

  const act = updateOpenProject(owner.id, pid, { status: 'active' });
  assert('Draft project transitions to active', act.ok && act.project.status === 'active');
  assert('Active public project visible in getPublicProjectView', getPublicProjectView(pid, { trackView: false }) !== null);

  const paused = updateOpenProject(owner.id, pid, { status: 'paused' });
  assert('Active project transitions to paused', paused.ok && paused.project.status === 'paused');

  const linked = updateOpenProject(owner.id, pid, {
    addLink: { label: 'GitHub Repo', url: 'https://github.com/example/repo', kind: 'repo' }
  });
  assert('Project link added and stored', linked.ok && linked.project.links.some((l) => l.label === 'GitHub Repo' && l.kind === 'repo'));

  const collabByEmail = updateOpenProject(owner.id, pid, {
    addCollaboratorIdentifier: peer.email || peer.id
  });
  assert('Collaborator invited by email/id', collabByEmail.ok && collabByEmail.project.collaboratorIds.includes(peer.id));

  const stepId = draftProj.project.steps[0].id;
  const collabToggle = updateOpenProject(peer.id, pid, { toggleStepId: stepId });
  assert('Collaborator can toggle project step done', collabToggle.ok && collabToggle.project.steps[0].done === true);

  const comp = updateOpenProject(owner.id, pid, { status: 'completed' });
  assert('Project transitions to completed', comp.ok && comp.project.status === 'completed');

  const arch = updateOpenProject(owner.id, pid, { status: 'archived' });
  assert('Project transitions to archived', arch.ok && arch.project.status === 'archived');
}

// ---------------------------------------------------------------------------
// 2. Open Rooms: allowReason=false, allowVoteChange=true, resultsVisibility=after_vote / after_close
// ---------------------------------------------------------------------------
const roomRes = createOpenRoom(owner.id, {
  type: 'quick_vote',
  title: 'Visibility Test Room',
  question: 'Which option wins?',
  options: ['Option Alpha', 'Option Beta'],
  scope: 'public',
  allowReason: false,
  allowVoteChange: true,
  resultsVisibility: 'after_vote'
});
assert('Open Room saves specialized settings', roomRes.ok && roomRes.room.allowReason === false && roomRes.room.allowVoteChange === true && roomRes.room.resultsVisibility === 'after_vote');
if (roomRes.ok) {
  const rid = roomRes.room.id;
  const beforeVote = getPublicRoomView(rid, { trackView: false, hasVoted: false });
  assert('Results hidden before vote (after_vote mode)', beforeVote?.resultsHidden === true && beforeVote?.totalVotes === 0);

  const v1 = voteInOpenRoom(rid, { optionId: roomRes.room.options[0].id, userId: peer.id, reason: 'Should be ignored' });
  assert('Vote recorded and reason suppressed when allowReason=false', v1.ok && v1.room.responses.length === 0 && v1.room.options[0].voteCount === 1);

  const v2 = voteInOpenRoom(rid, { optionId: roomRes.room.options[1].id, userId: peer.id });
  assert('Vote switched when allowVoteChange=true', v2.ok && v2.room.options[0].voteCount === 0 && v2.room.options[1].voteCount === 1);

  const afterVote = getPublicRoomView(rid, { trackView: false, hasVoted: true });
  assert('Results visible after vote', afterVote?.resultsHidden === false && afterVote?.totalVotes === 1);
  // Free public share-link slot (5/5 cap) before subsequent Idea->Project conversion test
  updateOpenRoomStatus(owner.id, rid, 'closed');
}

// ---------------------------------------------------------------------------
// 3. Skill Proof Lab: self-review blocked 403, peer review decision (request_revision -> peer_approve), non-admin cannot verify
// ---------------------------------------------------------------------------
const proofRes = submitSkillProof(owner.id, {
  domain: 'coding',
  skillName: 'TypeScript Testing',
  title: 'End-to-End Subflow Verification',
  evidenceUrl: 'https://example.com/proof-evidence',
  explanation: 'Built and ran automated lifecycle tests across all modules.',
  isPublic: true
});
assert('Skill proof with evidence starts as evidence_submitted', proofRes.ok && proofRes.proof.status === 'evidence_submitted');
if (proofRes.ok) {
  const prId = proofRes.proof.id;
  const selfRev = reviewSkillProof(owner.id, prId, { rating: 5, feedback: 'Trying to approve my own proof here', decision: 'peer_approve' });
  assert('Self-review blocked with 403', !selfRev.ok && selfRev.status === 403);

  const nonAdminVerify = reviewSkillProof(peer.id, prId, { rating: 5, feedback: 'Trying to grant verified as regular peer', decision: 'verify' });
  if (peer.platformRole !== 'platform_admin') {
    assert('Non-admin verify decision blocked with 403', !nonAdminVerify.ok && nonAdminVerify.status === 403);
  } else {
    assert('Admin verify decision allowed', nonAdminVerify.ok && nonAdminVerify.proof.status === 'verified');
  }

  const revReq = reviewSkillProof(peer.id, prId, { rating: 3, feedback: 'Please clarify test coverage details.', decision: 'request_revision' });
  if (peer.platformRole !== 'platform_admin') {
    assert('Peer request_revision transitions proof to revision_requested', revReq.ok && revReq.proof.status === 'revision_requested');
  }
}

// ---------------------------------------------------------------------------
// 4. Skill Exchange: cancel & dispute with reason
// ---------------------------------------------------------------------------
const exList = createSkillExchangeListing(owner.id, {
  kind: 'offer',
  title: 'Code Review Exchange Test',
  description: 'Offering thorough architecture review for UI feedback.',
  skills: 'architecture, review',
  availability: 'Evenings',
  helpType: 'review',
  locationMode: 'remote',
  scope: 'public'
});
assert('Skill exchange listing created', exList.ok);
if (exList.ok) {
  const prop1 = proposeSkillExchange(peer.id, { listingId: exList.listing.id, message: 'Interested in exchanging reviews!' });
  assert('Exchange proposal created', prop1.ok);
  if (prop1.ok) {
    const acc = respondSkillExchangeMatch(owner.id, prop1.match.id, 'accept');
    assert('Exchange proposal accepted', acc.ok && acc.match.status === 'accepted');

    const badDispute = respondSkillExchangeMatch(peer.id, prop1.match.id, 'dispute', { reason: 'no' });
    assert('Short dispute reason rejected', !badDispute.ok && badDispute.status === 400);

    const dispute = respondSkillExchangeMatch(peer.id, prop1.match.id, 'dispute', { reason: 'Deliverable scope changed mid-way.' });
    assert('Accepted exchange transitions to disputed with reason', dispute.ok && dispute.match.status === 'disputed' && dispute.match.disputeReason === 'Deliverable scope changed mid-way.');
  }

  const exList2 = createSkillExchangeListing(owner.id, {
    kind: 'need',
    title: 'Need Copywriting Review',
    description: 'Looking for someone to review landing page copy.',
    skills: 'writing',
    availability: 'Flexible',
    helpType: 'review',
    locationMode: 'remote',
    scope: 'public'
  });
  if (exList2.ok) {
    const prop2 = proposeSkillExchange(peer.id, { listingId: exList2.listing.id, message: 'Happy to help review your copy!' });
    if (prop2.ok) {
      const cancelRes = respondSkillExchangeMatch(peer.id, prop2.match.id, 'cancel', { reason: 'Schedule conflict' });
      assert('Pending exchange cancelled with reason', cancelRes.ok && cancelRes.match.status === 'cancelled' && cancelRes.match.cancelReason === 'Schedule conflict');
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Challenge Relay: unverified default submission, creator review, creator close blocks new join/submit, archive
// ---------------------------------------------------------------------------
const chRes = createRelayChallenge(owner.id, {
  title: 'Relay Review Lifecycle Test',
  description: 'Build a minimal test script and submit summary.',
  category: 'skill',
  difficulty: 'easy',
  skillTags: 'testing'
});
assert('Relay challenge created active', chRes.ok && chRes.challenge.status === 'active');
if (chRes.ok) {
  const cid = chRes.challenge.id;
  joinRelayChallenge(peer.id, cid);
  const subRes = submitRelayResult(peer.id, cid, { summary: 'Completed all lifecycle assertions cleanly.' });
  assert('Submission defaults to pending (unverified)', subRes.ok && subRes.challenge.submissions[0].reviewStatus === 'pending');

  const subId = subRes.ok ? subRes.challenge.submissions[0].id : '';
  const nonOwnerRev = reviewRelaySubmission(peer.id, cid, subId, 'verified', 'self approve');
  assert('Non-creator cannot review challenge submission', !nonOwnerRev.ok && nonOwnerRev.status === 403);

  const ownerRev = reviewRelaySubmission(owner.id, cid, subId, 'verified', 'Solid evidence!');
  assert('Creator verifies peer submission', ownerRev.ok && ownerRev.challenge.submissions[0].reviewStatus === 'verified' && ownerRev.challenge.submissions[0].reviewerNote === 'Solid evidence!');

  const closed = closeRelayChallenge(owner.id, cid, 'closed');
  assert('Creator closes challenge', closed.ok && closed.challenge.status === 'closed');

  const blockedSubmit = submitRelayResult(owner.id, cid, { summary: 'Should fail on closed challenge.' });
  assert('Closed challenge blocks new submissions', !blockedSubmit.ok && blockedSubmit.status === 400);

  const archived = closeRelayChallenge(owner.id, cid, 'archived');
  assert('Creator archives challenge', archived.ok && archived.challenge.status === 'archived');
}

// ---------------------------------------------------------------------------
// 6. Idea Garden: status lifecycle (seeking_collaborator -> closed blocks contribution -> open -> converted preserving lineage)
// ---------------------------------------------------------------------------
const ideaRes = createIdeaEntry(owner.id, {
  kind: 'idea',
  title: 'Idea Garden Lineage Test',
  body: 'Testing full collaboration lineage and lifecycle states.',
  scope: 'public',
  seekingCollaborators: true
});
assert('Idea starts as seeking_collaborator', ideaRes.ok && ideaRes.idea.status === 'seeking_collaborator');
if (ideaRes.ok) {
  const iid = ideaRes.idea.id;
  const c1 = contributeToIdea(peer.id, iid, { kind: 'refinement', body: 'Add concise onboarding checklist step.' });
  assert('Contribution appended to idea lineage', c1.ok && c1.idea.lineage.length === 1);

  const cls = updateIdeaStatus(owner.id, iid, { status: 'closed' });
  assert('Author closes idea', cls.ok && cls.idea.status === 'closed' && cls.idea.seekingCollaborators === false);

  const blockedContrib = contributeToIdea(peer.id, iid, { kind: 'solution', body: 'Should be rejected while closed' });
  assert('Closed idea blocks new contributions', !blockedContrib.ok && blockedContrib.status === 400);

  updateIdeaStatus(owner.id, iid, { status: 'open' });
  const conv = convertIdeaToProject(owner.id, iid);
  assert('Idea converts to Open Project preserving lineage step', conv.ok && conv.project.sourceIdeaId === iid && conv.project.steps.length >= 1);
  const updatedIdea = db.ideaEntries.find((x) => x.id === iid);
  assert('Converted idea marked status=converted with lineage intact', updatedIdea?.status === 'converted' && updatedIdea.lineage.length === 1);
}

// ---------------------------------------------------------------------------
// 7. Small Wins: member records a small win & sees it in experience state feed
// ---------------------------------------------------------------------------
const winRes = recordMemberSmallWin({
  communityId: comm.id,
  userId: owner.id,
  title: 'Shipped full subflow verification suite',
  domain: 'project',
  context: 'All 7 gaps verified end-to-end'
});
assert('Small win recorded persistently', winRes.ok && winRes.smallWin.domain === 'project');
if (winRes.ok) {
  const dupWin = recordMemberSmallWin({
    communityId: comm.id,
    userId: owner.id,
    title: 'Shipped full subflow verification suite',
    domain: 'project'
  });
  assert('Duplicate same-day small win rejected', !dupWin.ok);

  const exp = buildCommunityExperienceState(comm.id, owner.id);
  assert('Recorded small win appears in community experience smallWins feed', exp.smallWins.some((w) => w.id === winRes.smallWin.id && w.kind === 'member_win'));
}

} finally {
  saveDatabase(snapshot);
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
