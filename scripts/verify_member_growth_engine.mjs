import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dbOperations, getDatabase, saveDatabase } from '../lib/db/store.ts';
import { createOrGetReferral, trackReferralEvent } from '../lib/services/subscriptionService.ts';
import {
  buildPublicAchievementData,
  buildPublicChallengeSummary,
  buildPublicCommunitySummary,
  buildPublicWeeklyRecapData,
  getPublicPassportMeta
} from '../lib/services/publicDiscoveryService.ts';
import { buildFullSnapshotPayload } from '../lib/db/supabase.ts';
import {
  processTelegramUpdate,
  TELEGRAM_ADMIN_COMMANDS,
  TELEGRAM_MEMBER_COMMANDS
} from '../lib/services/telegramBotProcessor.ts';

const DB_PATH = path.resolve(process.cwd(), 'data/community_os_db.json');
const ORIGINAL_DB_SNAPSHOT = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, 'utf8') : null;

const RUN_ID = `mge_${Date.now()}`;
const APP_URL = 'https://community-outcome.ghazghazibahaeddin.workers.dev';
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`✅ PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`❌ FAIL: ${name}`);
    console.error(`   ${err?.message || err}`);
  }
}

try {
  const db = getDatabase();
  const soloUserId = `usr_solo_${RUN_ID}`;
  const friendUserId = `usr_friend_${RUN_ID}`;
  const privateUserId = `usr_priv_${RUN_ID}`;
  const publicCommId = `comm_pub_${RUN_ID}`;
  const privateCommId = `comm_priv_${RUN_ID}`;
  const publicSlug = `pub-${RUN_ID}`;
  const privateSlug = `priv-${RUN_ID}`;
  const challengeId = `chl_pub_${RUN_ID}`;
  const privateChallengeId = `chl_priv_${RUN_ID}`;

  db.users.push(
    {
      id: soloUserId,
      name: 'Solo Builder',
      email: 'solo.secret@example.com',
      avatar: '',
      bio: 'Building solo',
      platformRole: 'user',
      createdAt: new Date().toISOString(),
      identities: {},
      passport: {
        displayName: 'Solo Builder',
        biography: 'Independent member with zero communities',
        skills: [{ name: 'TypeScript', verified: false }],
        interests: [],
        languages: ['en'],
        collaborationPreferences: '',
        portfolioLinks: [],
        isPublic: true
      },
      privacy: {
        showBio: true,
        showSkills: true,
        showVerifiedOnly: false,
        allowDiscovery: true,
        allowCrossCommunitySharing: true,
        shareableRecordIds: []
      }
    },
    {
      id: friendUserId,
      name: 'Invited Friend',
      email: 'friend.secret@example.com',
      avatar: '',
      bio: '',
      platformRole: 'user',
      createdAt: new Date().toISOString(),
      identities: {},
      passport: {
        displayName: 'Invited Friend',
        biography: '',
        skills: [],
        interests: [],
        languages: ['en'],
        collaborationPreferences: '',
        portfolioLinks: [],
        isPublic: true
      },
      privacy: {
        showBio: true,
        showSkills: true,
        showVerifiedOnly: false,
        allowDiscovery: true,
        allowCrossCommunitySharing: true,
        shareableRecordIds: []
      }
    },
    {
      id: privateUserId,
      name: 'Private Ghost',
      email: 'ghost.private@example.com',
      avatar: '',
      bio: 'Hidden bio',
      platformRole: 'user',
      createdAt: new Date().toISOString(),
      identities: {},
      passport: {
        displayName: 'Private Ghost',
        biography: 'Do not leak me',
        skills: [],
        interests: [],
        languages: ['en'],
        collaborationPreferences: '',
        portfolioLinks: [],
        isPublic: false
      },
      privacy: {
        showBio: false,
        showSkills: false,
        showVerifiedOnly: true,
        allowDiscovery: false,
        allowCrossCommunitySharing: false,
        shareableRecordIds: []
      }
    }
  );

  db.communities.push(
    {
      id: publicCommId,
      slug: publicSlug,
      name: `Open Builders ${RUN_ID}`,
      description: 'Public community for testing Member Growth Engine',
      category: 'engineering',
      avatar: '',
      coverImage: '',
      ownerId: soloUserId,
      createdAt: new Date().toISOString(),
      rules: ['Be kind', 'Share evidence'],
      discordConfig: { connected: false, status: 'not_configured' },
      telegramConfig: { connected: true, status: 'connected' },
      contributionCategories: [],
      settings: { requireInviteCode: false }
    },
    {
      id: privateCommId,
      slug: privateSlug,
      name: `Secret Vault ${RUN_ID}`,
      description: 'Invite-only private community',
      category: 'private',
      avatar: '',
      coverImage: '',
      ownerId: privateUserId,
      createdAt: new Date().toISOString(),
      rules: ['Invite only'],
      discordConfig: { connected: false, status: 'not_configured' },
      telegramConfig: { connected: false, status: 'not_configured' },
      contributionCategories: [],
      settings: { requireInviteCode: true }
    }
  );

  db.requests.push(
    {
      id: `req_pub_${RUN_ID}`,
      communityId: publicCommId,
      creatorId: soloUserId,
      title: `Public Request ${RUN_ID}`,
      description: 'Open for all',
      category: 'engineering',
      skillsRequired: ['TypeScript'],
      priority: 'high',
      deadline: new Date(Date.now() + 86400000 * 5).toISOString(),
      status: 'open',
      visibility: 'public',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: `req_priv_${RUN_ID}`,
      communityId: publicCommId,
      creatorId: soloUserId,
      title: `INTERNAL SECRET REQUEST ${RUN_ID}`,
      description: 'Do not expose',
      category: 'security',
      skillsRequired: [],
      priority: 'urgent',
      deadline: new Date(Date.now() + 86400000 * 5).toISOString(),
      status: 'open',
      visibility: 'community',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  );

  if (!db.communityChallenges) db.communityChallenges = [];
  if (!db.challengeParticipants) db.challengeParticipants = [];
  db.communityChallenges.push(
    {
      id: challengeId,
      communityId: publicCommId,
      title: `Ship Sprint ${RUN_ID}`,
      description: 'Public community sprint challenge',
      mode: 'collective',
      schedule: 'weekly',
      metric: 'verified_contributions',
      targetCount: 5,
      startDate: new Date(Date.now() - 86400000).toISOString(),
      endDate: new Date(Date.now() + 86400000 * 6).toISOString(),
      status: 'active',
      createdBy: soloUserId,
      createdAt: new Date().toISOString()
    },
    {
      id: privateChallengeId,
      communityId: privateCommId,
      title: `Hidden Challenge ${RUN_ID}`,
      description: 'Must never appear publicly',
      mode: 'collective',
      schedule: 'weekly',
      metric: 'check_ins',
      targetCount: 5,
      startDate: new Date(Date.now() - 86400000).toISOString(),
      endDate: new Date(Date.now() + 86400000 * 6).toISOString(),
      status: 'active',
      createdBy: privateUserId,
      createdAt: new Date().toISOString()
    }
  );
  saveDatabase(db);

  await test('Zero-community Personal Goals CRUD & step progress calculation', async () => {
    const goal = dbOperations.createPersonalGoal({
      userId: soloUserId,
      title: 'Launch OSS Package',
      description: 'Publish v1.0',
      steps: ['Write docs', 'Add tests']
    });
    assert.equal(goal.progressPct, 0);
    assert.equal(goal.status, 'active');

    const toggled1 = dbOperations.togglePersonalGoalStep(soloUserId, goal.id, goal.steps[0].id, true);
    assert.equal(toggled1?.progressPct, 50);

    const toggled2 = dbOperations.togglePersonalGoalStep(soloUserId, goal.id, goal.steps[1].id, true);
    assert.equal(toggled2?.progressPct, 100);
    assert.equal(toggled2?.status, 'completed');

    // Cross-user isolation
    assert.equal(dbOperations.updatePersonalGoal(friendUserId, goal.id, { title: 'Hacked' }), null);
    assert.equal(dbOperations.deletePersonalGoal(friendUserId, goal.id), false);
    assert.equal(dbOperations.deletePersonalGoal(soloUserId, goal.id), true);
  });

  await test('Personal Outcome Portfolio enforces personal_entry honesty (cannot spoof verified)', async () => {
    const item = dbOperations.createPersonalPortfolioItem({
      userId: soloUserId,
      title: 'Built CLI Tool',
      roleDescription: 'Creator',
      category: 'project',
      evidenceUrl: 'https://example.com/cli',
      isPublic: true
    });
    assert.equal(item.verificationStatus, 'personal_entry');
    assert.equal(item.outcomeRecordId, '');

    // Attempt to spoof verificationStatus via update
    const updated = dbOperations.updatePersonalPortfolioItem(soloUserId, item.id, {
      title: 'Built CLI Tool v2',
      verificationStatus: 'verified'
    });
    assert.equal(updated?.verificationStatus, 'personal_entry');
    assert.equal(updated?.title, 'Built CLI Tool v2');
    assert.equal(dbOperations.deletePersonalPortfolioItem(friendUserId, item.id), false);
    assert.equal(dbOperations.deletePersonalPortfolioItem(soloUserId, item.id), true);
  });

  await test('Account-level platform referral blocks self-referral and deduplicates conversions', async () => {
    const ref = createOrGetReferral({
      referrerUserId: soloUserId,
      communityId: 'platform',
      targetType: 'platform',
      targetId: 'platform'
    });
    assert.ok(ref.referralCode);
    const click = trackReferralEvent(ref.referralCode, 'click');
    assert.equal(click.success, true);
    assert.equal(click.referral?.clicksCount, 1);

    const selfConv = trackReferralEvent(ref.referralCode, 'conversion', soloUserId);
    assert.equal(selfConv.success, false);
    assert.equal(selfConv.selfReferral, true);

    const conv1 = trackReferralEvent(ref.referralCode, 'conversion', friendUserId);
    assert.equal(conv1.success, true);
    assert.equal(conv1.referral?.conversionsCount, 1);

    const convDup = trackReferralEvent(ref.referralCode, 'conversion', friendUserId);
    assert.equal(convDup.success, true);
    assert.equal(convDup.duplicate, true);
    assert.equal(convDup.referral?.conversionsCount, 1);
  });

  await test('Public community & challenge summaries enforce strict privacy (no invite-only, no internal requests, no emails)', async () => {
    const pubComm = buildPublicCommunitySummary(getDatabase(), publicSlug, APP_URL);
    assert.ok(pubComm);
    assert.equal(pubComm.openRequests.length, 1);
    assert.ok(pubComm.openRequests[0].title.includes('Public Request'));
    assert.ok(!JSON.stringify(pubComm).includes('INTERNAL SECRET REQUEST'));
    assert.ok(!JSON.stringify(pubComm).includes('solo.secret@example.com'));

    assert.equal(buildPublicCommunitySummary(getDatabase(), privateSlug, APP_URL), null);

    const pubChl = buildPublicChallengeSummary(getDatabase(), challengeId, APP_URL);
    assert.ok(pubChl);
    assert.ok(pubChl.telegramDeepLink.includes(`start=chl_${challengeId}`));
    assert.equal(buildPublicChallengeSummary(getDatabase(), privateChallengeId, APP_URL), null);

    const privMeta = getPublicPassportMeta(getDatabase(), privateUserId);
    assert.equal(privMeta?.isPublic, false);
  });

  await test('Telegram inline_query returns public results only and excludes private entities', async () => {
    const reply = await processTelegramUpdate(
      {
        update_id: Date.now(),
        inline_query: {
          id: `iq_${RUN_ID}`,
          from: { id: 999888777, first_name: 'Tester', language_code: 'en' },
          query: RUN_ID
        }
      },
      { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
      { suppressExternalSideEffects: true }
    );
    assert.equal(reply.method, 'answerInlineQuery');
    const serialized = JSON.stringify(reply.results || []);
    assert.ok(serialized.includes(`Open Builders ${RUN_ID}`), 'Public community missing from inline_query');
    assert.ok(serialized.includes(`Ship Sprint ${RUN_ID}`), 'Public challenge missing from inline_query');
    assert.ok(!serialized.includes(`Secret Vault ${RUN_ID}`), 'Private community leaked in inline_query');
    assert.ok(!serialized.includes(`Hidden Challenge ${RUN_ID}`), 'Private challenge leaked in inline_query');
    assert.ok(!serialized.includes('ghost.private@example.com'), 'Private email leaked');
    assert.ok(!serialized.includes('Private Ghost'), 'Private passport leaked in inline_query');
  });

  await test('Telegram /start deep links handle chl_, com_, p_, and ref_ safely', async () => {
    const ref = createOrGetReferral({
      referrerUserId: soloUserId,
      communityId: 'platform',
      targetType: 'platform',
      targetId: 'platform'
    });
    const clicksBefore = ref.clicksCount;

    const chlRes = await processTelegramUpdate(
      {
        message: {
          message_id: 101,
          chat: { id: 111222, type: 'private' },
          from: { id: 111222, first_name: 'Tester', language_code: 'en' },
          text: `/start chl_${challengeId}`
        }
      },
      { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
      { suppressExternalSideEffects: true }
    );
    assert.equal(chlRes.method, 'sendMessage');
    assert.ok((chlRes.text || '').includes(`Ship Sprint ${RUN_ID}`));

    const comRes = await processTelegramUpdate(
      {
        message: {
          message_id: 102,
          chat: { id: 111222, type: 'private' },
          from: { id: 111222, first_name: 'Tester', language_code: 'en' },
          text: `/start com_${privateSlug}`
        }
      },
      { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
      { suppressExternalSideEffects: true }
    );
    assert.ok((comRes.text || '').toLowerCase().includes('invite-only'));

    const privPassportRes = await processTelegramUpdate(
      {
        message: {
          message_id: 103,
          chat: { id: 111222, type: 'private' },
          from: { id: 111222, first_name: 'Tester', language_code: 'en' },
          text: `/start p_${privateUserId}`
        }
      },
      { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
      { suppressExternalSideEffects: true }
    );
    assert.ok((privPassportRes.text || '').toLowerCase().includes('private'));

    const refRes = await processTelegramUpdate(
      {
        message: {
          message_id: 104,
          chat: { id: 111222, type: 'private' },
          from: { id: 111222, first_name: 'Tester', language_code: 'en' },
          text: `/start ref_${ref.referralCode}`
        }
      },
      { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
      { suppressExternalSideEffects: true }
    );
    assert.ok((refRes.text || '').includes('Invited'));
    const updatedRef = (getDatabase().referrals || []).find((r) => r.referralCode === ref.referralCode);
    assert.equal(updatedRef?.clicksCount, clicksBefore + 1);
  });

  await test('Saved Opportunities CRUD & cross-user isolation', async () => {
    const saved = dbOperations.saveItem({
      userId: soloUserId,
      itemType: 'challenge',
      itemId: challengeId,
      communityId: publicCommId,
      title: 'Ship Sprint Bookmark',
      url: `/challenge/${challengeId}`
    });
    assert.ok(saved.id);
    // Deduplicates duplicate save for same user+itemType+itemId
    const dup = dbOperations.saveItem({
      userId: soloUserId,
      itemType: 'challenge',
      itemId: challengeId,
      title: 'Ship Sprint Updated'
    });
    assert.equal(dup.id, saved.id);
    assert.equal(dup.title, 'Ship Sprint Updated');
    assert.equal(dbOperations.getSavedItemsForUser(friendUserId).length, 0);
    assert.equal(dbOperations.removeSavedItem(friendUserId, saved.id), false);
    assert.equal(dbOperations.removeSavedItem(soloUserId, saved.id), true);
  });

  await test('Notification Preferences, Personal Commitments & Skill Anti-Spoofing', async () => {
    const prefs = dbOperations.updateNotificationPreferences(soloUserId, {
      replies: false,
      skillMatches: true,
      digestFrequency: 'weekly'
    });
    assert.equal(prefs?.replies, false);
    assert.equal(prefs?.digestFrequency, 'weekly');

    const badPrefs = dbOperations.updateNotificationPreferences(soloUserId, {
      digestFrequency: 'invalid_value'
    });
    assert.equal(badPrefs?.digestFrequency, 'weekly');

    // Attempt to spoof verified: true & verificationSource: 'evidence_verified'
    const updatedUser = dbOperations.updatePassport(soloUserId, {
      skills: [
        { name: 'Rust', verified: true, verificationSource: 'evidence_verified' }
      ],
      canHelpWith: ['TypeScript', 'Architecture'],
      needsHelpWith: ['Growth Strategy']
    });
    const rust = updatedUser?.passport?.skills.find((s) => s.name === 'Rust');
    assert.equal(rust?.verified, false);
    assert.equal(rust?.verificationSource, 'self');
    assert.deepEqual(updatedUser?.passport?.canHelpWith, ['TypeScript', 'Architecture']);
    assert.deepEqual(updatedUser?.passport?.needsHelpWith, ['Growth Strategy']);

    // Personal commitment works independently with communityId === 'personal'
    const cmt = dbOperations.createPersonalCommitment({
      userId: soloUserId,
      agreedWhat: 'Ship open-source v1.0 changelog'
    });
    assert.equal(cmt.communityId, 'personal');
    assert.equal(cmt.status, 'active');

    // addPassportSkillOffer helper
    const offered = dbOperations.addPassportSkillOffer(soloUserId, 'Code Review', 'can_help');
    assert.ok(offered?.passport?.canHelpWith?.includes('Code Review'));
  });

  await test('Public Achievement Card & Weekly Recap return real metrics only and enforce privacy', async () => {
    const ach = buildPublicAchievementData(getDatabase(), soloUserId, APP_URL);
    assert.ok(ach);
    assert.equal(ach.verifiedContributionsCount, 0);
    assert.equal(ach.earnedBadges.length, 0);
    assert.equal(ach.verifiedSkills.length, 0); // Rust was self-added, must NOT be listed as verified
    assert.equal(buildPublicAchievementData(getDatabase(), privateUserId, APP_URL), null);

    // Self can still view own private card
    const selfAch = buildPublicAchievementData(getDatabase(), privateUserId, APP_URL, { isSelf: true });
    assert.ok(selfAch);
    assert.equal(selfAch.isPublic, false);

    // Weekly Recap respects showRecap: false
    const recap = buildPublicWeeklyRecapData(getDatabase(), soloUserId, APP_URL);
    assert.ok(recap);
    assert.equal(recap.hasActivity, false);
    dbOperations.updatePrivacy(soloUserId, { showRecap: false });
    assert.equal(buildPublicWeeklyRecapData(getDatabase(), soloUserId, APP_URL), null);
    assert.ok(buildPublicWeeklyRecapData(getDatabase(), soloUserId, APP_URL, { isSelf: true }));
    dbOperations.updatePrivacy(soloUserId, { showRecap: true });
  });

  await test('Supabase full_db_snapshot_v1 includes personalGoals and savedItems', async () => {
    const snap = buildFullSnapshotPayload(getDatabase());
    assert.ok(Array.isArray(snap.personalGoals));
    assert.ok(Array.isArray(snap.savedItems));
  });

  await test('Telegram command scopes separate member vs admin commands and enforce RBAC', async () => {
    const memberCmds = new Set(TELEGRAM_MEMBER_COMMANDS.map((c) => c.command));
    const adminCmds = new Set(TELEGRAM_ADMIN_COMMANDS.map((c) => c.command));

    for (const restricted of ['setup', 'stats', 'review', 'announce', 'admin', 'shield', 'disputes', 'poll', 'event_create', 'status']) {
      assert.ok(!memberCmds.has(restricted), `Admin command /${restricted} leaked into TELEGRAM_MEMBER_COMMANDS`);
      assert.ok(adminCmds.has(restricted), `Admin command /${restricted} missing from TELEGRAM_ADMIN_COMMANDS`);
    }
    for (const memberCmd of ['profile', 'request', 'offer', 'contribute', 'challenges', 'impact', 'settings', 'community']) {
      assert.ok(memberCmds.has(memberCmd), `Member command /${memberCmd} missing from TELEGRAM_MEMBER_COMMANDS`);
    }

    // Link soloUser (owner of publicComm) and friendUser (regular member of publicComm)
    const dbNow = getDatabase();
    const owner = dbNow.users.find((u) => u.id === soloUserId);
    const member = dbNow.users.find((u) => u.id === friendUserId);
    owner.identities.telegramId = '5001001';
    member.identities.telegramId = '5001002';
    dbNow.memberships.push(
      { id: `m_own_${RUN_ID}`, userId: soloUserId, communityId: publicCommId, role: 'community_owner', status: 'verified', joinedAt: new Date().toISOString(), onboardingStatus: 'started' },
      { id: `m_mem_${RUN_ID}`, userId: friendUserId, communityId: publicCommId, role: 'member', status: 'verified', joinedAt: new Date().toISOString(), onboardingStatus: 'started' }
    );
    saveDatabase(dbNow);

    // Regular member calling /stats MUST be blocked
    const deniedStats = await processTelegramUpdate(
      {
        message: {
          message_id: 201,
          chat: { id: 5001002, type: 'private' },
          from: { id: 5001002, first_name: 'Member', language_code: 'en' },
          text: '/stats'
        }
      },
      { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
      { suppressExternalSideEffects: true, selectedCommunityId: publicCommId }
    );
    assert.ok((deniedStats.text || '').toLowerCase().includes('restricted'), `Expected RBAC denial, got: ${deniedStats.text}`);

    // Owner calling /stats, /setup, /impact, /challenges, /settings, /profile MUST succeed
    for (const cmd of ['/stats', '/setup', '/impact', '/challenges', '/settings', '/profile']) {
      const res = await processTelegramUpdate(
        {
          message: {
            message_id: 202 + cmd.length,
            chat: { id: 5001001, type: 'private' },
            from: { id: 5001001, first_name: 'Owner', language_code: 'en' },
            text: cmd
          }
        },
        { APP_URL, TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot' },
        { suppressExternalSideEffects: true, selectedCommunityId: publicCommId }
      );
      assert.ok(res.text && !res.text.includes('Unknown command'), `Command ${cmd} failed: ${res.text}`);
    }
  });
} finally {
  if (ORIGINAL_DB_SNAPSHOT !== null) {
    fs.writeFileSync(DB_PATH, ORIGINAL_DB_SNAPSHOT, 'utf8');
  }
}

console.log(`\nMember Growth Engine Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
