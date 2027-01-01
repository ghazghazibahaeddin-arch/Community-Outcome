// Community Outcome — Master Spec Lifecycle Verification
// Tests: Open Rooms draft/publish/unpublish/archive, Focus Sprint pause/resume/cancel/expiry,
// Weekly Story curation (storyNote + hiddenKeys + Draft/Publish privacy isolation).
// Restores the database snapshot cleanly on exit.

import { getDatabase, saveDatabase } from '../lib/db/store';
import {
  addFeedbackResponse,
  cancelFocusSprint,
  completeFocusSprint,
  createFeedbackRequest,
  createOpenProject,
  createOpenRoom,
  getPublicRoomView,
  joinFocusSprint,
  manageFeedbackRequest,
  pauseFocusSprint,
  promoteFeedbackResponseToProjectStep,
  respondInOpenRoom,
  resumeFocusSprint,
  startFocusSprint,
  updateOpenRoomStatus,
  voteInOpenRoom
} from '../lib/services/growthEngineService';
import { buildPublicWeeklyRecapData } from '../lib/services/publicDiscoveryService';

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) {
    console.log(`PASS: ${label}`);
    passed++;
  } else {
    console.error(`FAIL: ${label}`);
    failed++;
  }
}

async function run() {
  const snapshot = JSON.parse(JSON.stringify(getDatabase()));
  const suffix = Date.now().toString(36);
  const ownerId = `usr_spec_owner_${suffix}`;
  const otherId = `usr_spec_other_${suffix}`;

  try {
    const db = getDatabase();
    db.users.push(
      {
        id: ownerId,
        name: 'Spec Owner',
        email: `owner_${suffix}@example.com`,
        avatar: '',
        platformRole: 'user',
        passport: { displayName: 'Spec Owner', biography: '', skills: [], isPublic: true },
        privacy: {
          showBio: true,
          showSkills: true,
          showVerifiedOnly: false,
          allowDiscovery: true,
          allowCrossCommunitySharing: true,
          shareableRecordIds: [],
          showRecap: true
        },
        createdAt: new Date().toISOString()
      },
      {
        id: otherId,
        name: 'Spec Guest',
        email: `other_${suffix}@example.com`,
        avatar: '',
        platformRole: 'user',
        passport: { displayName: 'Spec Guest', biography: '', skills: [], isPublic: true },
        privacy: {
          showBio: true,
          showSkills: true,
          showVerifiedOnly: false,
          allowDiscovery: true,
          allowCrossCommunitySharing: true,
          shareableRecordIds: [],
          showRecap: true
        },
        createdAt: new Date().toISOString()
      }
    );
    saveDatabase(db);

    // 1. Open Rooms lifecycle: Draft -> Public Open -> Unpublish (Draft) -> Closed -> Archived
    const draftRes = createOpenRoom(ownerId, {
      type: 'help_decide',
      title: 'Draft Architecture Vote',
      question: 'Which approach should we ship first?',
      options: ['Approach A', 'Approach B'],
      scope: 'public',
      status: 'draft'
    });
    assert(draftRes.ok && draftRes.room.status === 'draft', 'Open Room saves cleanly in draft status');
    const rmId = draftRes.room.id;
    assert(getPublicRoomView(rmId, { trackView: false }) === null, 'Draft Open Room is hidden from public URL / OG');
    const voteDraft = voteInOpenRoom(rmId, { optionId: draftRes.room.options[0].id, userId: otherId });
    assert(!voteDraft.ok && voteDraft.status === 400, 'Draft Open Room rejects votes (400)');
    const respDraft = respondInOpenRoom(rmId, { userId: otherId, body: 'Trying to comment on draft' });
    assert(!respDraft.ok && respDraft.status === 400, 'Draft Open Room rejects responses (400)');

    const pubRes = updateOpenRoomStatus(ownerId, rmId, 'open');
    assert(pubRes.ok && pubRes.room.status === 'open', 'Owner can publish draft Open Room to open');
    assert(getPublicRoomView(rmId, { trackView: false }) !== null, 'Published Open Room is visible on public view');
    const voteOpen = voteInOpenRoom(rmId, { optionId: draftRes.room.options[0].id, userId: otherId });
    assert(voteOpen.ok, 'Published Open Room accepts votes');

    const unpubRes = updateOpenRoomStatus(ownerId, rmId, 'draft');
    assert(unpubRes.ok && getPublicRoomView(rmId, { trackView: false }) === null, 'Unpublishing Open Room immediately revokes public view');

    const archRes = updateOpenRoomStatus(ownerId, rmId, 'archived');
    assert(archRes.ok && archRes.room.status === 'archived' && archRes.room.votes.length === 1, 'Archiving Open Room preserves vote records');
    const voteArch = voteInOpenRoom(rmId, { optionId: draftRes.room.options[1].id, userId: ownerId });
    assert(!voteArch.ok && voteArch.status === 400, 'Archived Open Room blocks new votes');

    // 2. Focus Sprint lifecycle: active -> paused -> resumed -> cancelled + host-only + expiry
    const spRes = startFocusSprint(ownerId, { title: 'Write spec tests', durationMinutes: 25, scope: 'public' });
    assert(spRes.ok && spRes.sprint.status === 'active', 'Focus Sprint starts in active status');
    const spId = spRes.sprint.id;

    const nonHostPause = pauseFocusSprint(otherId, spId);
    assert(!nonHostPause.ok && nonHostPause.status === 403, 'Non-host cannot pause Focus Sprint (403)');

    const pauseRes = pauseFocusSprint(ownerId, spId);
    assert(pauseRes.ok && pauseRes.sprint.status === 'paused' && typeof pauseRes.sprint.remainingSecondsOnPause === 'number', 'Host can pause Focus Sprint keeping remaining seconds');

    const resumeRes = resumeFocusSprint(ownerId, spId);
    assert(resumeRes.ok && resumeRes.sprint.status === 'active' && !resumeRes.sprint.pausedAt, 'Host can resume Focus Sprint extending endsAt');

    const cancelRes = cancelFocusSprint(ownerId, spId);
    assert(cancelRes.ok && cancelRes.sprint.status === 'cancelled', 'Host can stop/cancel Focus Sprint');

    const joinCancelled = joinFocusSprint(otherId, spId);
    assert(!joinCancelled.ok && joinCancelled.status === 400, 'Cancelled Focus Sprint blocks new joins');

    // Expired reliability window check
    const staleRes = startFocusSprint(ownerId, { title: 'Stale sprint', durationMinutes: 10, scope: 'public' });
    const staleDb = getDatabase();
    const stale = staleDb.focusSprints.find((s) => s.id === staleRes.sprint.id);
    stale.endsAt = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
    saveDatabase(staleDb);
    const joinExpired = joinFocusSprint(otherId, staleRes.sprint.id);
    assert(!joinExpired.ok && joinExpired.error.includes('expired'), 'Stale Focus Sprint auto-expires past 24h reliability window');

    // 3. Weekly Story curation (storyNote + hiddenKeys + Draft/Publish)
    const sprintDoneRes = startFocusSprint(ownerId, { title: 'Public completed sprint', durationMinutes: 10, scope: 'public' });
    completeFocusSprint(ownerId, sprintDoneRes.sprint.id, 'Shipped lifecycle validation tests');
    const privateSprintKey = `sprint:${sprintDoneRes.sprint.id}`;

    const storyDb = getDatabase();
    const ownerRec = storyDb.users.find((u) => u.id === ownerId);
    ownerRec.privacy.weeklyStoryNote = 'Focused heavily on reliability this week.';
    ownerRec.privacy.weeklyStoryHiddenKeys = [privateSprintKey];
    saveDatabase(storyDb);

    const selfStory = buildPublicWeeklyRecapData(getDatabase(), ownerId, 'https://example.com', { isSelf: true });
    assert(
      Boolean(selfStory && selfStory.storyNote === 'Focused heavily on reliability this week.' && selfStory.highlights.some((h) => h.key === privateSprintKey && h.hiddenFromPublic === true)),
      'Owner sees own reflection note and hidden highlight marked hiddenFromPublic'
    );

    const guestStory = buildPublicWeeklyRecapData(getDatabase(), ownerId, 'https://example.com', { isSelf: false });
    assert(
      Boolean(guestStory && guestStory.storyNote === 'Focused heavily on reliability this week.' && !guestStory.highlights.some((h) => h.key === privateSprintKey) && !('hiddenKeys' in guestStory)),
      'Public guest never sees hidden highlights or raw hiddenKeys list'
    );

    // Unpublish Weekly Story (Draft mode)
    const hideDb = getDatabase();
    hideDb.users.find((u) => u.id === ownerId).privacy.showRecap = false;
    saveDatabase(hideDb);
    assert(buildPublicWeeklyRecapData(getDatabase(), ownerId, 'https://example.com', { isSelf: false }) === null, 'Unpublished Weekly Story returns null to guests');
    assert(buildPublicWeeklyRecapData(getDatabase(), ownerId, 'https://example.com', { isSelf: true }) !== null, 'Owner can still preview unpublished Weekly Story draft');

    // 4. Feedback Close / Reopen & Convert Feedback Response to Project Step (attributed, idempotent)
    const projRes = createOpenProject(ownerId, {
      title: 'Feedback Linked Project',
      summary: 'Testing feedback to step flow',
      goal: 'Ship cleanly',
      scope: 'personal'
    });
    assert(projRes.ok, 'Linked Open Project created for Feedback conversion test');
    const fbPrivate = createFeedbackRequest(ownerId, {
      title: 'Private Review Draft',
      question: 'Should stay private?'
    });
    assert(fbPrivate.ok && addFeedbackResponse(otherId, fbPrivate.request.id, { body: 'Should be blocked 403' }).status === 403, 'Private Feedback request blocks non-owner responder (403)');
    const fbRes = createFeedbackRequest(ownerId, {
      title: 'Review Project Architecture',
      question: 'What step should we add next?',
      linkedProjectId: projRes.project.id,
      visibility: 'public'
    });
    assert(fbRes.ok, 'Feedback request linked to Open Project created');
    const respAdd = addFeedbackResponse(otherId, fbRes.request.id, { body: 'Add input validation tests before launch' });
    assert(respAdd.ok, 'Responder adds feedback note');
    const respId = respAdd.request.responses[0].id;

    const fbClose = manageFeedbackRequest(ownerId, fbRes.request.id, { close: true });
    assert(fbClose.ok && fbClose.request.status === 'closed', 'Owner closes Feedback request');
    const fbBlocked = addFeedbackResponse(otherId, fbRes.request.id, { body: 'Should be blocked while closed' });
    assert(!fbBlocked.ok && fbBlocked.status === 400, 'Closed Feedback request rejects new responses');
    const fbReopen = manageFeedbackRequest(ownerId, fbRes.request.id, { reopen: true });
    assert(fbReopen.ok && fbReopen.request.status === 'open', 'Owner explicitly reopens closed Feedback request');

    const stepForbidden = promoteFeedbackResponseToProjectStep(otherId, fbRes.request.id, respId);
    assert(!stepForbidden.ok && stepForbidden.status === 403, 'Non-owner cannot convert Feedback response into project step (403)');
    const step1 = promoteFeedbackResponseToProjectStep(ownerId, fbRes.request.id, respId);
    assert(
      step1.ok &&
        step1.project.steps.some((s) => s.id === step1.stepId && s.milestone === `feedback:${fbRes.request.id}`),
      'Owner converts Feedback response into attributed Open Project step'
    );
    const stepDup = promoteFeedbackResponseToProjectStep(ownerId, fbRes.request.id, respId);
    assert(stepDup.ok && stepDup.duplicate === true, 'Duplicate Feedback-to-Project-Step conversion is idempotent');
  } finally {
    saveDatabase(snapshot);
  }

  console.log(`\nMaster Spec Lifecycle Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
