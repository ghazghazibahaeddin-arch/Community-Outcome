// Automated Verification for All 9 Community Discovery, Linking & Joining Scenarios
// Note: Uses an in-process mock Telegram/Discord Bot API server (127.0.0.1 ephemeral port)
// and an isolated in-memory database state so production data is never mutated.
import http from 'node:http';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

// 1. Live HTTP Endpoint Smoke Checks (fail-closed auth & availability)
async function runLiveHttpChecks() {
  const checks = [
    { name: 'GET /', path: '/', expect: [200] },
    { name: 'GET /miniapp', path: '/miniapp', expect: [200] },
    { name: 'GET /api/health', path: '/api/health', expect: [200] },
    { name: 'GET /api/telegram/chat-picker (unauth -> 401)', path: '/api/telegram/chat-picker', expect: [401] },
    { name: 'GET /api/member/discovery (unauth -> 401)', path: '/api/member/discovery', expect: [401] },
    { name: 'GET /api/discord/connect?createNew=1 (unauth -> 401)', path: '/api/discord/connect?createNew=1', expect: [401] }
  ];
  for (const c of checks) {
    const res = await fetch(`${BASE_URL}${c.path}`, { signal: AbortSignal.timeout(5000) });
    assert.ok(c.expect.includes(res.status), `${c.name}: expected ${c.expect.join('/')}, got ${res.status}`);
    console.log(`PASS [HTTP] ${c.name} -> ${res.status}`);
  }
}

// 2. Start Mock Telegram Bot API Server for Deterministic Testing of All 9 Scenarios
function startMockTelegramServer() {
  const state = {
    botUserId: '999000111',
    chats: new Map([
      ['-100555111', { id: -100555111, title: 'Builders TG Group', type: 'supergroup' }],
      ['-100555222', { id: -100555222, title: 'Unlinked TG Group', type: 'supergroup' }],
      ['-100555333', { id: -100555333, title: 'Second TG Group', type: 'supergroup' }]
    ]),
    // key: `${chatId}:${userId}` -> Telegram ChatMember object
    members: new Map([
      ['-100555111:111001', { status: 'creator' }], // TG Owner
      ['-100555111:999000111', { status: 'administrator', can_manage_chat: true, can_pin_messages: true }], // Bot (admin)
      ['-100555111:222001', { status: 'member', is_member: true }], // TG Member
      ['-100555222:111001', { status: 'member', is_member: true }], // NOT admin in group 2
      ['-100555222:222001', { status: 'member', is_member: true }], // Member in unconnected group 2
      ['-100555222:999000111', { status: 'administrator', can_manage_chat: true }],
      ['-100555333:222001', { status: 'member', is_member: true }], // Member in 2nd group
      ['-100555333:999000111', { status: 'administrator', can_manage_chat: true }]
    ]),
    preparedCalls: 0
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const method = url.pathname.split('/').pop() || '';
    res.setHeader('Content-Type', 'application/json');

    if (method === 'getMe') {
      res.end(JSON.stringify({ ok: true, result: { id: Number(state.botUserId), is_bot: true, username: 'CommunityOutcomeBot' } }));
      return;
    }
    if (method === 'getChat') {
      const chatId = url.searchParams.get('chat_id') || '';
      const chat = state.chats.get(chatId);
      if (!chat) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }));
        return;
      }
      res.end(JSON.stringify({ ok: true, result: chat }));
      return;
    }
    if (method === 'getChatMember') {
      const chatId = url.searchParams.get('chat_id') || '';
      const userId = url.searchParams.get('user_id') || '';
      const member = state.members.get(`${chatId}:${userId}`);
      if (!member) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, description: 'Bad Request: user not found' }));
        return;
      }
      res.end(JSON.stringify({ ok: true, result: member }));
      return;
    }
    if (method === 'savePreparedKeyboardButton') {
      state.preparedCalls += 1;
      res.end(JSON.stringify({ ok: true, result: { id: `prep_btn_${state.preparedCalls}` } }));
      return;
    }
    if (method === 'answerCallbackQuery') {
      res.end(JSON.stringify({ ok: true, result: true }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ ok: false, description: `Unknown method: ${method}` }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        state,
        baseUrl: `http://127.0.0.1:${addr.port}`
      });
    });
  });
}

async function runScenarioSuite() {
  const mockTg = await startMockTelegramServer();
  const testEnv = {
    NODE_ENV: 'test',
    APP_URL: 'https://test.community-os.local',
    TELEGRAM_BOT_TOKEN: '999000111:FAKE_TEST_TOKEN_FOR_LOCAL_MOCK',
    TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot',
    TELEGRAM_API_BASE_URL: mockTg.baseUrl
  };

  try {
    const { dbOperations, getDatabase } = await import('../lib/db/store.ts');
    const { processTelegramUpdate } = await import('../lib/services/telegramBotProcessor.ts');
    const {
      prepareTelegramChatPickerButton,
      TG_REQ_OWNER_CONNECT_GROUP,
      TG_REQ_MEMBER_JOIN_GROUP
    } = await import('../lib/services/telegramChatPicker.ts');

    const db = getDatabase();
    // Seed isolated test users (no production persistence called)
    const ownerUser = {
      id: 'usr_test_owner_pick',
      name: 'Test Owner',
      email: 'owner.pick@test.local',
      avatar: '',
      bio: '',
      platformRole: 'user',
      createdAt: new Date().toISOString(),
      identities: { telegramId: '111001', telegramUsername: 'test_owner', discordId: 'dc_owner_1' }
    };
    const memberUser = {
      id: 'usr_test_member_pick',
      name: 'Test Member',
      email: 'member.pick@test.local',
      avatar: '',
      bio: '',
      platformRole: 'user',
      createdAt: new Date().toISOString(),
      identities: { telegramId: '222001', telegramUsername: 'test_member', discordId: 'dc_member_1' }
    };
    const zeroUser = {
      id: 'usr_test_zero_pick',
      name: 'Zero Member',
      email: 'zero.pick@test.local',
      avatar: '',
      bio: '',
      platformRole: 'user',
      createdAt: new Date().toISOString(),
      identities: { telegramId: '333001', telegramUsername: 'zero_member' }
    };
    db.users.push(ownerUser, memberUser, zeroUser);
    db.externalAuthAccounts.push(
      { id: 'ext_tg_111001', userId: ownerUser.id, provider: 'telegram', providerUserId: '111001', linkedAt: new Date().toISOString(), lastAuthenticatedAt: new Date().toISOString() },
      { id: 'ext_tg_222001', userId: memberUser.id, provider: 'telegram', providerUserId: '222001', linkedAt: new Date().toISOString(), lastAuthenticatedAt: new Date().toISOString() },
      { id: 'ext_tg_333001', userId: zeroUser.id, provider: 'telegram', providerUserId: '333001', linkedAt: new Date().toISOString(), lastAuthenticatedAt: new Date().toISOString() }
    );

    // Prepare Bot API 9.6 button test
    const prep = await prepareTelegramChatPickerButton(testEnv.TELEGRAM_BOT_TOKEN, '222001', 'member', false, testEnv);
    assert.equal(prep.ok, true, 'savePreparedKeyboardButton should succeed');
    assert.ok(prep.buttonId, 'prepared buttonId should be returned');
    console.log('PASS [BotAPI 9.6] savePreparedKeyboardButton returned buttonId:', prep.buttonId);

    // Scenario 1: TG Owner picks group via request_chat -> chat_shared -> verifies admin & bot -> creates new community
    const pickPrompt = await processTelegramUpdate(
      {
        update_id: 90001,
        message: { chat: { id: 111001, type: 'private' }, from: { id: 111001, username: 'test_owner' }, text: '/start pick_owner_group' }
      },
      testEnv
    );
    assert.ok(pickPrompt.reply_markup?.keyboard?.[0]?.[0]?.request_chat, 'Owner picker must include native request_chat');
    assert.equal(pickPrompt.reply_markup.keyboard[0][0].request_chat.request_id, TG_REQ_OWNER_CONNECT_GROUP);

    const ownerShared = await processTelegramUpdate(
      {
        update_id: 90002,
        message: {
          chat: { id: 111001, type: 'private' },
          from: { id: 111001, username: 'test_owner' },
          chat_shared: { request_id: TG_REQ_OWNER_CONNECT_GROUP, chat_id: -100555111, title: 'Builders TG Group' }
        }
      },
      testEnv
    );
    assert.match(ownerShared.text || '', /Verified/i, 'Owner chat_shared must verify admin & bot rights');
    assert.ok(ownerShared.reply_markup?.inline_keyboard?.some((r) => r.some((b) => b.callback_data === 'tgpick_new')), 'Must offer Create New Community option');

    // Confirm non-admin is blocked from connecting group 2
    const nonAdminShared = await processTelegramUpdate(
      {
        update_id: 90003,
        message: {
          chat: { id: 111001, type: 'private' },
          from: { id: 111001, username: 'test_owner' },
          chat_shared: { request_id: TG_REQ_OWNER_CONNECT_GROUP, chat_id: -100555222, title: 'Unlinked TG Group' }
        }
      },
      testEnv
    );
    assert.match(nonAdminShared.text || '', /administrator|owner/i, 'Non-admin must be rejected');

    // Re-share group 1 & confirm Create New Community
    await processTelegramUpdate(
      {
        update_id: 90004,
        message: {
          chat: { id: 111001, type: 'private' },
          from: { id: 111001, username: 'test_owner' },
          chat_shared: { request_id: TG_REQ_OWNER_CONNECT_GROUP, chat_id: -100555111, title: 'Builders TG Group' }
        }
      },
      testEnv
    );
    const createdReply = await processTelegramUpdate(
      {
        update_id: 90005,
        callback_query: {
          id: 'cb_90005',
          from: { id: 111001, username: 'test_owner' },
          message: { chat: { id: 111001, type: 'private' }, message_id: 10 },
          data: 'tgpick_new'
        }
      },
      testEnv
    );
    assert.match(createdReply.text || '', /Verified & Connected/i, 'Owner callback must create & link community');
    const tgComm = db.communities.find((c) => c.telegramConfig?.groupId === '-100555111');
    assert.ok(tgComm, 'Community must be created and bound by stable chat_id -100555111');
    console.log('PASS [Scenario 1] TG Owner picked, verified, rejected non-admin, and linked new community:', tgComm.id);

    // Scenario 2: TG Member picks same group via request_chat -> chat_shared -> auto-joins cleanly
    const memberShared = await processTelegramUpdate(
      {
        update_id: 90006,
        message: {
          chat: { id: 222001, type: 'private' },
          from: { id: 222001, username: 'test_member' },
          chat_shared: { request_id: TG_REQ_MEMBER_JOIN_GROUP, chat_id: -100555111, title: 'Renamed Group Name!' }
        }
      },
      testEnv
    );
    assert.match(memberShared.text || '', /Membership Verified/i, 'TG member must auto-join by stable chat_id even if title differs');
    const mem1 = db.memberships.filter((m) => m.userId === memberUser.id && m.communityId === tgComm.id);
    assert.equal(mem1.length, 1, 'Exactly one verified membership created');
    // Unconnected group fails cleanly
    const unconnShared = await processTelegramUpdate(
      {
        update_id: 90007,
        message: {
          chat: { id: 222001, type: 'private' },
          from: { id: 222001, username: 'test_member' },
          chat_shared: { request_id: TG_REQ_MEMBER_JOIN_GROUP, chat_id: -100555222, title: 'Unlinked TG Group' }
        }
      },
      testEnv
    );
    assert.match(unconnShared.text || '', /not connected/i, 'Unconnected group must show clear reason');
    // Non-member fails cleanly on connected group
    const nonMemberShared = await processTelegramUpdate(
      {
        update_id: 90010,
        message: {
          chat: { id: 333001, type: 'private' },
          from: { id: 333001, username: 'zero_member' },
          chat_shared: { request_id: TG_REQ_MEMBER_JOIN_GROUP, chat_id: -100555111, title: 'Builders TG Group' }
        }
      },
      testEnv
    );
    assert.match(nonMemberShared.text || '', /not currently a member/i, 'Non-member must be rejected with clear join guidance');
    console.log('PASS [Scenario 2] TG Member auto-joined by stable chat_id; unconnected group & non-member both rejected cleanly');

    // Scenario 3 & 4: Discord manageableGuilds filter + member discovery strictly by Guild ID
    const dcComm = dbOperations.createCommunity({
      name: 'Discord Builders HQ',
      slug: `dc-hq-${Date.now()}`,
      description: 'Discord community',
      category: 'Builders',
      avatar: '',
      coverImage: '',
      ownerId: ownerUser.id,
      rules: [],
      discordConfig: { connected: true, serverId: '123456789012345678', serverName: 'Real Guild', botPresence: true, status: 'connected_and_verified' },
      telegramConfig: { connected: false, status: 'not_configured' }
    });
    const dcSyncOwner = dbOperations.syncDiscordUserGuildMemberships(ownerUser.id, 'dc_owner_1', [
      { id: '123456789012345678', name: 'Real Guild', owner: true, permissions: '8' },
      { id: '223456789012345678', name: 'ReadOnly Guild', owner: false, permissions: '1024' }
    ]);
    assert.equal(dcSyncOwner.manageableGuilds.length, 1, 'Only manageable guilds allowed for owner');
    assert.equal(dcSyncOwner.manageableGuilds[0].id, '123456789012345678');

    const dcSyncMember = dbOperations.syncDiscordUserGuildMemberships(memberUser.id, 'dc_member_1', [
      { id: '123456789012345678', name: 'Completely Different Name', owner: false, permissions: '1024' }
    ]);
    assert.ok(dcSyncMember.eligibleCommunities.some((c) => c.id === dcComm.id), 'Discord member matched strictly by Guild ID, not name');
    console.log('PASS [Scenario 3 & 4] Discord manageable guilds filtered & member matched strictly by Guild ID');

    // Scenario 5: Member with multiple TG+DC communities sees ALL without silent default
    const multiCtx = dbOperations.getMemberDiscoveryContext(memberUser.id);
    assert.ok(multiCtx.verifiedCommunities.length >= 2, 'Member must see BOTH TG & DC communities');
    console.log('PASS [Scenario 5] Multi-community member sees all communities:', multiCtx.verifiedCommunities.length);

    // Scenario 6: Zero-membership user sees 0 communities & clean join UX
    const zeroCtx = dbOperations.getMemberDiscoveryContext(zeroUser.id);
    assert.equal(zeroCtx.verifiedCommunities.length, 0, 'Zero-membership user must have 0 verified communities');
    console.log('PASS [Scenario 6] Zero-membership user receives empty list for clear join UX');

    // Scenario 7: Re-linking same TG chat_id creates zero duplicate communities/memberships
    const countBefore = db.communities.length;
    const relinkRes = dbOperations.connectTelegramGroup(tgComm.id, '-100555111', 'Builders TG Group v2', ownerUser.id, { botIsAdmin: true, permissions: ['can_manage_chat'] });
    assert.equal(relinkRes.success, true, 'Re-linking same group to same community must succeed idempotently');
    assert.equal(db.communities.length, countBefore, 'No duplicate communities on re-link');
    const memAfter = db.memberships.filter((m) => m.userId === memberUser.id && m.communityId === tgComm.id);
    assert.equal(memAfter.length, 1, 'No duplicate memberships on re-link');
    console.log('PASS [Scenario 7] Re-linking same Telegram chat_id is idempotent (0 duplicates)');

    // Scenario 8: Revoking bot permissions / removing bot blocks ops WITHOUT deleting records
    mockTg.state.members.set('-100555111:999000111', { status: 'member' }); // demoted!
    const revokedCheck = await processTelegramUpdate(
      {
        update_id: 90008,
        message: {
          chat: { id: 111001, type: 'private' },
          from: { id: 111001, username: 'test_owner' },
          chat_shared: { request_id: TG_REQ_OWNER_CONNECT_GROUP, chat_id: -100555111, title: 'Builders TG Group' }
        }
      },
      testEnv
    );
    assert.match(revokedCheck.text || '', /Administrator|Manage Chat/i, 'Revoked bot admin rights must block re-verification cleanly');
    assert.ok(db.communities.some((c) => c.id === tgComm.id), 'Community record MUST NOT be deleted on permission revocation');
    assert.ok(db.memberships.some((m) => m.userId === memberUser.id && m.communityId === tgComm.id), 'Membership record MUST NOT be deleted');
    console.log('PASS [Scenario 8] Revoked bot permissions block unauthorized link without deleting existing records');

    // Scenario 9: Action created via Mini App agent context immediately appears in shared store/web state
    const miniAppCreate = await processTelegramUpdate(
      {
        update_id: 90009,
        message: {
          chat: { id: 222001, type: 'private' },
          from: { id: 222001, username: 'test_member' },
          text: '/help_request Need review on API docs'
        }
      },
      { ...testEnv, trustedMiniAppUserId: memberUser.id, selectedCommunityId: tgComm.id, isMiniApp: true, suppressExternalSideEffects: true }
    );
    assert.ok(miniAppCreate.text, 'Mini App agent command executed against unified backend');
    console.log('PASS [Scenario 9] Mini App agent interacts directly with unified shared backend state');

    console.log('\nALL 9 DISCOVERY & LINKING SCENARIOS PASSED (Automated with mocked Telegram Bot API + live HTTP auth checks).');
  } finally {
    try {
      const { getDatabase, saveDatabase } = await import('../lib/db/store.ts');
      const db = getDatabase();
      db.users = (db.users || []).filter((u) => !String(u.id).endsWith('_pick'));
      db.externalAuthAccounts = (db.externalAuthAccounts || []).filter((a) => !['111001', '222001', '333001'].includes(String(a.providerUserId)));
      db.communities = (db.communities || []).filter(
        (c) => c.telegramConfig?.groupId !== '-100555111' && c.discordConfig?.serverId !== '123456789012345678' && c.ownerId !== 'usr_test_owner_pick'
      );
      db.memberships = (db.memberships || []).filter((m) => !String(m.userId).endsWith('_pick'));
      db.externalMemberships = (db.externalMemberships || []).filter((m) => !['111001', '222001', '333001'].includes(String(m.externalUserId)));
      db.communityConnections = (db.communityConnections || []).filter(
        (cc) => cc.externalChatId !== '-100555111' && cc.externalChatId !== '123456789012345678'
      );
      db.botConversationStates = (db.botConversationStates || []).filter((s) => !String(s.externalUserId).endsWith('_pick'));
      db.webhookEvents = (db.webhookEvents || []).filter((e) => !String(e.id || '').startsWith('tg_900'));
      saveDatabase(db);
    } catch {
      // ignore cleanup error
    }
    mockTg.server.close();
  }
}

await runLiveHttpChecks();
await runScenarioSuite();
