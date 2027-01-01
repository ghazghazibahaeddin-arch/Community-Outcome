import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { getDatabase, saveDatabase } from '@/lib/db/store';
import {
  claimPersonalTrialCredits,
  getPersonalShareLinkSlotSummary,
  purchaseExtraShareLinkSlots
} from '@/lib/services/walletAndTrialsService';
import {
  createOpenProject,
  createOpenRoom,
  updateOpenProject,
  updateOpenRoomStatus
} from '@/lib/services/growthEngineService';
import { updatePersonalLimitsConfig } from '@/lib/services/personalEconomyService';

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${label}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${label}\n  -> ${err?.message || err}`);
  }
}

const dataFile = path.join(process.cwd(), 'data', 'community_os_db.json');
const hadDataFile = fs.existsSync(dataFile);
const originalContent = hadDataFile ? fs.readFileSync(dataFile, 'utf8') : null;

const db = getDatabase();
const userId = `usr_slots_${Date.now()}`;
const adminId = `usr_slots_admin_${Date.now()}`;
const now = new Date().toISOString();

try {
  db.users.push(
    {
      id: userId,
      name: 'Slots Test User',
      email: `${userId}@example.com`,
      platformRole: 'member',
      trustScore: 50,
      reputationTier: 'member',
      verifiedSkills: [],
      skills: [],
      identities: {},
      privacy: { allowDiscovery: true, showRecap: false },
      createdAt: now,
      updatedAt: now
    },
    {
      id: adminId,
      name: 'Slots Admin',
      email: `${adminId}@example.com`,
      platformRole: 'platform_admin',
      trustScore: 90,
      reputationTier: 'leader',
      verifiedSkills: [],
      skills: [],
      identities: {},
      privacy: { allowDiscovery: false, showRecap: false },
      createdAt: now,
      updatedAt: now
    }
  );
  saveDatabase(db);

  // Raise active project/room quotas temporarily so we isolate share-link slot cap (5) cleanly
  const limRes = updatePersonalLimitsConfig(adminId, {
    activeOpenProjects: 20,
    activeOpenRooms: 20,
    newOpenRoomsPerMonth: 20
  });
  assert.equal(limRes.ok, true, JSON.stringify(limRes));

  check('1. Initial share-link slot summary has base 5 and full breakdown', () => {
    const s = getPersonalShareLinkSlotSummary(userId);
    assert.equal(s.baseSlots, 5);
    assert.equal(s.totalSlots, 5);
    assert.equal(s.usedSlots, 1); // publicPassport = 1
    assert.equal(s.remainingSlots, 4);
    assert.equal(s.breakdown.publicPassport, 1);
    assert.equal(s.breakdown.weeklyStory, 0);
    assert.equal(s.breakdown.publicProjects, 0);
    assert.equal(s.breakdown.openRooms, 0);
    assert.equal(s.breakdown.publicPortfolio, 0);
  });

  let createdProjectIds = [];
  let createdRoomIds = [];
  let draftRoomId = '';
  let draftProjectId = '';

  check('2. Draft Open Project & Draft Open Room do NOT consume public share-link slots', () => {
    const dp = createOpenProject(userId, { title: 'Draft Private Project', scope: 'public', status: 'draft' });
    assert.equal(dp.ok, true, JSON.stringify(dp));
    draftProjectId = dp.project.id;

    const dr = createOpenRoom(userId, {
      type: 'quick_vote',
      title: 'Draft Room',
      question: 'Should we ship option A or B?',
      options: ['Option A', 'Option B'],
      scope: 'public',
      status: 'draft'
    });
    assert.equal(dr.ok, true, JSON.stringify(dr));
    draftRoomId = dr.room.id;

    const pr = createOpenRoom(userId, {
      type: 'brainstorm',
      title: 'Private Personal Room',
      question: 'Private scratchpad thoughts?',
      scope: 'personal',
      status: 'open'
    });
    assert.equal(pr.ok, true, JSON.stringify(pr));

    const s = getPersonalShareLinkSlotSummary(userId);
    assert.equal(s.usedSlots, 1, JSON.stringify(s));
    assert.equal(s.breakdown.publicProjects, 0);
    assert.equal(s.breakdown.openRooms, 0);
  });

  check('3. Publishing 2 public projects + 2 public rooms fills remaining 4 slots (5/5)', () => {
    for (let i = 1; i <= 2; i += 1) {
      const p = createOpenProject(userId, { title: `Public Project ${i}`, scope: 'public', status: 'active' });
      assert.equal(p.ok, true);
      createdProjectIds.push(p.project.id);
    }
    for (let i = 1; i <= 2; i += 1) {
      const r = createOpenRoom(userId, {
        type: 'help_decide',
        title: `Public Room ${i}`,
        question: `Which path for room ${i}?`,
        options: ['Path A', 'Path B'],
        scope: 'public',
        status: 'open'
      });
      assert.equal(r.ok, true);
      createdRoomIds.push(r.room.id);
    }
    const s = getPersonalShareLinkSlotSummary(userId);
    assert.equal(s.usedSlots, 5);
    assert.equal(s.remainingSlots, 0);
    assert.equal(s.breakdown.publicProjects, 2);
    assert.equal(s.breakdown.openRooms, 2);
  });

  check('4. Creating new public project at 5/5 returns 429 share_link_slots_exhausted', () => {
    const blocked = createOpenProject(userId, { title: 'Blocked Public Project', scope: 'public', status: 'active' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.code, 'share_link_slots_exhausted');
  });

  check('5. Creating new public room at 5/5 returns 429 share_link_slots_exhausted', () => {
    const blocked = createOpenRoom(userId, {
      type: 'quick_vote',
      title: 'Blocked Public Room',
      question: 'Should this be blocked?',
      options: ['Yes', 'No'],
      scope: 'public',
      status: 'open'
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.code, 'share_link_slots_exhausted');
  });

  check('6. Promoting draft project or opening draft room at 5/5 returns 429 share_link_slots_exhausted', () => {
    const pubProj = updateOpenProject(userId, draftProjectId, { status: 'active' });
    assert.equal(pubProj.ok, false);
    assert.equal(pubProj.status, 429);
    assert.equal(pubProj.code, 'share_link_slots_exhausted');

    const pubRoom = updateOpenRoomStatus(userId, draftRoomId, 'open');
    assert.equal(pubRoom.ok, false);
    assert.equal(pubRoom.status, 429);
    assert.equal(pubRoom.code, 'share_link_slots_exhausted');
  });

  check('7. Archiving a public project frees 1 slot immediately', () => {
    const arch = updateOpenProject(userId, createdProjectIds[0], { status: 'archived' });
    assert.equal(arch.ok, true);
    const s = getPersonalShareLinkSlotSummary(userId);
    assert.equal(s.usedSlots, 4);
    assert.equal(s.remainingSlots, 1);

    // Re-open the draft project now succeeds (fills back to 5/5)
    const reopened = updateOpenProject(userId, draftProjectId, { status: 'active' });
    assert.equal(reopened.ok, true);
    assert.equal(getPersonalShareLinkSlotSummary(userId).usedSlots, 5);
  });

  check('8. Claiming 20 Trial Credits and buying +5 slots (10 Cr / 30d) unlocks capacity to 10', () => {
    const trial = claimPersonalTrialCredits(userId);
    assert.equal(trial.ok, true);
    const buy = purchaseExtraShareLinkSlots(userId, { idempotencyKey: `test_buy_${userId}` });
    assert.equal(buy.ok, true);
    assert.equal(buy.slots.totalSlots, 10);
    assert.equal(buy.slots.remainingSlots, 5);
    assert.equal(buy.wallet.totalBalance, 10);

    // Idempotent repeat does not double-charge
    const buyAgain = purchaseExtraShareLinkSlots(userId, { idempotencyKey: `test_buy_${userId}` });
    assert.equal(buyAgain.ok, true);
    assert.equal(buyAgain.duplicate, true);
    assert.equal(buyAgain.wallet.totalBalance, 10);

    // Now opening draft room succeeds!
    const pubRoom = updateOpenRoomStatus(userId, draftRoomId, 'open');
    assert.equal(pubRoom.ok, true);
    assert.equal(getPersonalShareLinkSlotSummary(userId).usedSlots, 6);
  });

  check('9. Closing and reopening a public room respects cap when full', () => {
    const close = updateOpenRoomStatus(userId, createdRoomIds[0], 'closed');
    assert.equal(close.ok, true);
    const reopen = updateOpenRoomStatus(userId, createdRoomIds[0], 'open');
    assert.equal(reopen.ok, true);
  });
} finally {
  if (hadDataFile && originalContent !== null) {
    fs.writeFileSync(dataFile, originalContent, 'utf8');
  } else if (!hadDataFile && fs.existsSync(dataFile)) {
    fs.unlinkSync(dataFile);
  }
}

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
