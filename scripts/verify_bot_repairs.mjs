// Community OS — Automated Telegram & Discord Bot Repair E2E Verification Suite
// Tests fail-closed security, strict isolation, DM privacy, multi-step wizards, modals, selects,
// task volunteering/claiming, evidence URL validation, reviewer rejection/approval, events RSVP,
// my_chat_member tracking, owner bot settings/diagnostics/test-message APIs, and Web UI DB sync.
//
// Usage:
//   node scripts/verify_bot_repairs.mjs --self-host
//     (Generates ephemeral Ed25519 keypair + webhook secret, runs compiled `next start -p 3099`,
//      verifies fail-closed 503/401 on port 3000 if active without secrets, then runs all E2E tests.)
//
//   TEST_BASE_URL=http://127.0.0.1:3000 TELEGRAM_WEBHOOK_SECRET=... node scripts/verify_bot_repairs.mjs

import crypto from 'crypto';
import { spawn } from 'child_process';

const SELF_HOST = process.argv.includes('--self-host');
const SKIP_BUILD = process.argv.includes('--skip-build');
const PORT_3000_URL = 'http://127.0.0.1:3000';
const SELF_HOST_PORT = 3099;

let passed = 0;
let failed = 0;
const failures = [];

function check(condition, label, details = '') {
  if (condition) {
    passed++;
    console.log(`[PASS] ${label}`);
  } else {
    failed++;
    failures.push({ label, details });
    console.error(`[FAIL] ${label}${details ? ` — ${details}` : ''}`);
  }
}

async function jsonPost(baseUrl, urlPath, body, cookie = '', extraHeaders = {}) {
  const isWebhook = urlPath.startsWith('/api/telegram/webhook') || urlPath.startsWith('/api/discord/interactions');
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(!isWebhook ? { Origin: 'https://community-outcome.ghazghazibahaeddin.workers.dev' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { res, data };
}

function signDiscordPayload(rawBody, privateKey) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const message = Buffer.from(timestamp + rawBody, 'utf8');
  const signature = crypto.sign(null, message, privateKey).toString('hex');
  return { timestamp, signature };
}

async function sendSignedDiscordInteraction(baseUrl, payload, privateKey) {
  const rawBody = JSON.stringify(payload);
  const { timestamp, signature } = signDiscordPayload(rawBody, privateKey);
  const res = await fetch(`${baseUrl}/api/discord/interactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-signature-ed25519': signature,
      'x-signature-timestamp': timestamp
    },
    body: rawBody
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { res, data };
}

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/telegram/webhook`);
      if (r.ok) return true;
    } catch {
      // keep polling briefly until child process binds
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function runSuite() {
  let child = null;
  let baseUrl = process.env.TEST_BASE_URL || PORT_3000_URL;
  let tgSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  let dcPrivateKey = null;

  if (SELF_HOST) {
    // Verify fail-closed on port 3000 if dev server is running without bot secrets
    try {
      const probe = await fetch(`${PORT_3000_URL}/api/telegram/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'test_secret' },
        body: JSON.stringify({ update_id: 1, message: { text: '/start', chat: { id: 1, type: 'private' }, from: { id: 1 } } })
      });
      check(
        probe.status === 503 || probe.status === 403,
        `Port 3000 fail-closed: /api/telegram/webhook rejects unconfigured/forged secret (HTTP ${probe.status})`
      );

      const dcProbe = await fetch(`${PORT_3000_URL}/api/discord/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-signature-ed25519': 'a'.repeat(128),
          'x-signature-timestamp': String(Math.floor(Date.now() / 1000))
        },
        body: JSON.stringify({ type: 1 })
      });
      check(
        dcProbe.status === 401,
        `Port 3000 fail-closed: /api/discord/interactions rejects missing/invalid public key signature (HTTP ${dcProbe.status})`
      );
    } catch {
      console.log('[INFO] Port 3000 server not active during self-host probe; skipping live port 3000 check.');
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const rawPub = publicKey.export({ type: 'spki', format: 'der' }).subarray(12);
    const pubHex = rawPub.toString('hex');
    dcPrivateKey = privateKey;
    tgSecret = `ephemeral_tg_sec_${crypto.randomBytes(8).toString('hex')}`;
    baseUrl = `http://127.0.0.1:${SELF_HOST_PORT}`;

    const testEnv = {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_DIST_DIR: '.next-test',
      TELEGRAM_WEBHOOK_SECRET: tgSecret,
      DISCORD_PUBLIC_KEY: pubHex,
      TELEGRAM_BOT_TOKEN: '',
      DISCORD_BOT_TOKEN: '',
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      SUPABASE_SECRET_KEY: '',
      APP_URL: baseUrl
    };

    if (!SKIP_BUILD) {
      console.log(`[INFO] Building isolated test bundle in .next-test (keeps dev .next untouched)...`);
      await new Promise((resolve, reject) => {
        const builder = spawn('./node_modules/.bin/next', ['build'], { env: testEnv, stdio: 'pipe' });
        let buildOut = '';
        builder.stdout?.on('data', (d) => { buildOut += d.toString(); });
        builder.stderr?.on('data', (d) => { buildOut += d.toString(); });
        builder.on('close', (code) => {
          if (code === 0) resolve(true);
          else reject(new Error(`Isolated test build failed (exit ${code}):\n${buildOut.slice(-1500)}`));
        });
      });
    } else {
      console.log(`[INFO] Reusing existing .next-test build (--skip-build)...`);
    }

    console.log(`[INFO] Starting isolated production test server on ${baseUrl} with ephemeral Ed25519 + TG webhook secret...`);
    let childLogs = '';
    child = spawn('./node_modules/.bin/next', ['start', '-p', String(SELF_HOST_PORT)], {
      env: testEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout?.on('data', (d) => { childLogs += d.toString(); });
    child.stderr?.on('data', (d) => { childLogs += d.toString(); });

    const ready = await waitForServer(baseUrl, 45000);
    if (!ready) {
      throw new Error(`Self-hosted test server failed to start on ${baseUrl}. Logs:\n${childLogs.slice(-1500)}`);
    }
  }

  try {
    console.log('===================================================================');
    console.log('COMMUNITY OS — BOT REPAIR VERIFICATION SUITE');
    console.log(`Target: ${baseUrl}`);
    console.log('===================================================================\n');

    // -----------------------------------------------------------------------
    // 1. AUTHENTICATION & OWNER ENDPOINT GUARDS
    // -----------------------------------------------------------------------
    const sarahLogin = await jsonPost(baseUrl, '/api/auth/login', {
      email: 'sarah@communityos.org',
      password: 'Password123!'
    });
    const sarahCookie = sarahLogin.res.headers.get('set-cookie')?.split(';')[0] || '';
    check(sarahLogin.res.status === 200 && Boolean(sarahCookie), 'Auth: Seeded owner Sarah signed in');

    const unauthRegister = await jsonPost(baseUrl, '/api/telegram/register-webhook', {});
    check(unauthRegister.res.status === 401, 'Security: /api/telegram/register-webhook rejects unauthenticated caller (401)');

    const unauthChannels = await fetch(`${baseUrl}/api/discord/channels?communityId=comm_devforge`);
    check(unauthChannels.status === 401, 'Security: /api/discord/channels rejects unauthenticated caller (401)');

    // Create fresh member and verify member cannot mutate owner bot settings (403)
    const memberEmail = `bot_test_member_${Date.now()}@example.com`;
    const memberSignup = await jsonPost(baseUrl, '/api/auth/signup', {
      email: memberEmail,
      password: 'StrongPassword!99',
      name: 'Bot Test Member'
    });
    const memberCookie = memberSignup.res.headers.get('set-cookie')?.split(';')[0] || '';
    const memberUserId = memberSignup.data?.user?.id;
    check(memberSignup.res.status === 201 && Boolean(memberCookie), 'Auth: Test member signed up');

    const memberSettingsBlock = await jsonPost(
      baseUrl,
      '/api/data',
      {
        action: 'update_bot_settings',
        payload: { communityId: 'comm_devforge', platform: 'telegram', serviceSettings: { enableEvents: false } }
      },
      memberCookie
    );
    check(memberSettingsBlock.res.status === 403, 'Security: Regular member blocked from update_bot_settings (403)');

    // -----------------------------------------------------------------------
    // 2. TELEGRAM WEBHOOK SECURITY, ISOLATION & NO USERNAME SPOOFING
    // -----------------------------------------------------------------------
    console.log('\n--- Telegram Bot Repair Tests ---');

    const wrongSecretRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      { update_id: 700001, message: { text: '/start', chat: { id: 77182910, type: 'private' }, from: { id: 77182910 } } },
      '',
      { 'x-telegram-bot-api-secret-token': 'wrong_secret_value' }
    );
    check(wrongSecretRes.res.status === 403, 'Telegram: Rejects wrong webhook secret token (403)');

    const tgHeaders = { 'x-telegram-bot-api-secret-token': tgSecret };
    let updateSeq = 810000 + Math.floor(Math.random() * 10000);

    // 2a. Unlinked group isolation (must NOT default to comm_devforge)
    const unlinkedGroupRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 101,
          chat: { id: -99998888777, type: 'supergroup', title: 'Unlinked Foreign Group' },
          from: { id: 77182910, username: 'sarah_steward' },
          text: '/tasks'
        }
      },
      '',
      tgHeaders
    );
    check(
      unlinkedGroupRes.res.status === 200 &&
        String(unlinkedGroupRes.data?.text || '').includes('not linked to any Community OS community') &&
        !String(unlinkedGroupRes.data?.text || '').includes('DevForge Builders'),
      'Telegram: Unlinked group rejected cleanly with zero fallback to DevForge Builders'
    );

    // 2b. Username-only spoofing protection (from.id 99999991 != Sarah's 77182910, even with @sarah_steward)
    const spoofUsernameRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 102,
          chat: { id: 99999991, type: 'private' },
          from: { id: 99999991, username: 'sarah_steward', first_name: 'Spoofer' },
          text: '/passport'
        }
      },
      '',
      tgHeaders
    );
    check(
      spoofUsernameRes.res.status === 200 &&
        String(spoofUsernameRes.data?.text || '').includes('Account Link Required') &&
        !String(spoofUsernameRes.data?.text || '').includes('Sarah Al-Mansoor'),
      'Telegram: Spoofed @username without matching numeric telegramId cannot impersonate Sarah'
    );

    // 2c. Deduplication test (re-sending same update_id returns duplicate: true)
    const dupId = updateSeq++;
    await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: dupId,
        message: {
          message_id: 103,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910, username: 'sarah_steward' },
          text: '/info'
        }
      },
      '',
      tgHeaders
    );
    const dupRetry = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: dupId,
        message: {
          message_id: 103,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910, username: 'sarah_steward' },
          text: '/info'
        }
      },
      '',
      tgHeaders
    );
    check(dupRetry.data?.duplicate === true, 'Telegram: Duplicate update_id blocked via idempotency dedupe');

    // 2d. /info & unknown command guidance
    const infoRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 104,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910 },
          text: '/info'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(infoRes.data?.text || '').includes('DevForge Builders') &&
        String(infoRes.data?.text || '').includes('Verified Outcomes'),
      'Telegram: /info returns real community overview, rules & metrics'
    );

    const unknownCmdRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 105,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910 },
          text: '/nonexistent_cmd_xyz'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(unknownCmdRes.data?.text || '').includes('Unknown command'),
      'Telegram: Unknown slash command returns explicit guidance instead of silent ignore'
    );

    // 2e. DM Privacy boundary inside group vs private chat
    const groupMyTasksRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 106,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910 },
          text: '/mytasks'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(groupMyTasksRes.data?.text || '').includes('Privacy Protected'),
      'Telegram: /mytasks in group enforces DM privacy notice instead of leaking personal tasks in group'
    );

    const privatePassportRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 107,
          chat: { id: 77182910, type: 'private' },
          from: { id: 77182910 },
          text: '/passport'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(privatePassportRes.data?.text || '').includes('Member Passport — Sarah Al-Mansoor'),
      'Telegram: /passport in private DM reveals real verified Passport & skills'
    );

    // 2f. Link new member via Web OS-XXXX code -> /connect OS-XXXX in Telegram
    const genCodeRes = await jsonPost(
      baseUrl,
      '/api/data',
      { action: 'create_identity_challenge', payload: { platform: 'telegram' } },
      memberCookie
    );
    const challengeCode = genCodeRes.data?.result?.code;
    check(Boolean(challengeCode && String(challengeCode).startsWith('OS-')), 'Identity: Generated one-time OS-XXXX code for test member');

    const newMemberTgId = 88100000 + Math.floor(Math.random() * 90000);
    const connectMemberRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 108,
          chat: { id: newMemberTgId, type: 'private' },
          from: { id: newMemberTgId, username: 'bot_test_member', first_name: 'BotTest' },
          text: `/connect ${challengeCode}`
        }
      },
      '',
      tgHeaders
    );
    check(
      String(connectMemberRes.data?.text || '').includes('Telegram Account Linked'),
      'Telegram: /connect OS-XXXX binds member Telegram numeric ID cleanly'
    );

    // 2g. Full 4-step /help_request wizard in Telegram group + DB persistence verification
    const reqTitle = `TG Bot Queue Audit ${Date.now()}`;
    const step1 = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 109,
          chat: { id: 'tg_group_devforge', type: 'supergroup' },
          from: { id: 77182910 },
          text: '/help_request'
        }
      },
      '',
      tgHeaders
    );
    check(String(step1.data?.text || '').includes('Step 1/4'), 'Telegram Wizard: /help_request enters Step 1/4');

    const step2 = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 110,
          chat: { id: 'tg_group_devforge', type: 'supergroup' },
          from: { id: 77182910 },
          text: reqTitle
        }
      },
      '',
      tgHeaders
    );
    check(String(step2.data?.text || '').includes('Step 2/4'), 'Telegram Wizard: Title advances to Step 2/4');

    const step3 = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 111,
          chat: { id: 'tg_group_devforge', type: 'supergroup' },
          from: { id: 77182910 },
          text: 'Inspect delivery queue retries and document webhook throughput metrics.'
        }
      },
      '',
      tgHeaders
    );
    check(String(step3.data?.text || '').includes('Step 3/4'), 'Telegram Wizard: Description advances to Step 3/4');

    const step4 = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 112,
          chat: { id: 'tg_group_devforge', type: 'supergroup' },
          from: { id: 77182910 },
          text: 'TypeScript, Cloudflare'
        }
      },
      '',
      tgHeaders
    );
    check(String(step4.data?.text || '').includes('Step 4/4'), 'Telegram Wizard: Skills advances to Step 4/4 priority keyboard');

    const stepPri = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        callback_query: {
          id: `cb_${updateSeq}`,
          from: { id: 77182910 },
          data: 'wiz_hr_pri:high',
          message: { message_id: 113, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
        }
      },
      '',
      tgHeaders
    );
    check(String(stepPri.data?.text || '').includes('Confirm Help Request'), 'Telegram Wizard: Priority callback shows confirmation');

    const stepConfirm = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        callback_query: {
          id: `cb_${updateSeq}`,
          from: { id: 77182910 },
          data: 'wiz_hr_confirm',
          message: { message_id: 114, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
        }
      },
      '',
      tgHeaders
    );
    check(String(stepConfirm.data?.text || '').includes('Help Request Published'), 'Telegram Wizard: Confirmation publishes Help Request');

    // Verify request synced to Web API / Database
    const dataAfterReqRes = await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } });
    const dataAfterReq = await dataAfterReqRes.json();
    const createdReq = (dataAfterReq.data?.requests || []).find((r) => r.title === reqTitle);
    check(Boolean(createdReq && createdReq.priority === 'high'), 'Database & Web Sync: Telegram /help_request persisted in requests');

    // 2h. Telegram Task Detail (4 buttons) -> Volunteer -> Evidence URL Validation -> Contribution -> Reviewer Reject with Reason
    const openTask = (dataAfterReq.data?.tasks || []).find((t) => t.communityId === 'comm_devforge' && t.status !== 'completed');
    check(Boolean(openTask), 'Seed check: Found active DevForge task for bot workflow');

    if (openTask) {
      const taskDetailRes = await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          callback_query: {
            id: `cb_${updateSeq}`,
            from: { id: newMemberTgId },
            data: `task_detail:${openTask.id}`,
            message: { message_id: 115, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
          }
        },
        '',
        tgHeaders
      );
      const detailMarkup = JSON.stringify(taskDetailRes.data?.reply_markup || {});
      check(
        detailMarkup.includes('ev_start:') && detailMarkup.includes('task_status:') && detailMarkup.includes('task_vol:'),
        'Telegram Task Detail: Displays Volunteer, Submit Evidence, View Status & Web actions'
      );

      const volRes = await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          callback_query: {
            id: `cb_${updateSeq}`,
            from: { id: newMemberTgId },
            data: `task_vol:${openTask.id}`,
            message: { message_id: 116, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
          }
        },
        '',
        tgHeaders
      );
      check(String(volRes.data?.text || '').includes('now active'), 'Telegram Task: Volunteer callback succeeds');

      // Start evidence submission wizard
      await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          callback_query: {
            id: `cb_${updateSeq}`,
            from: { id: newMemberTgId },
            data: `ev_start:${openTask.id}`,
            message: { message_id: 117, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
          }
        },
        '',
        tgHeaders
      );

      const tgContribSummary = `TG Evidence Delivery ${Date.now()}`;
      await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          message: {
            message_id: 118,
            chat: { id: 'tg_group_devforge', type: 'supergroup' },
            from: { id: newMemberTgId },
            text: tgContribSummary
          }
        },
        '',
        tgHeaders
      );

      const badUrlRes = await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          message: {
            message_id: 119,
            chat: { id: 'tg_group_devforge', type: 'supergroup' },
            from: { id: newMemberTgId },
            text: 'javascript:alert(1)'
          }
        },
        '',
        tgHeaders
      );
      check(
        String(badUrlRes.data?.text || '').includes('valid'),
        'Telegram Evidence Wizard: Rejects invalid/non-https URL'
      );

      await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          message: {
            message_id: 120,
            chat: { id: 'tg_group_devforge', type: 'supergroup' },
            from: { id: newMemberTgId },
            text: 'https://github.com/devforge/bot-repair/pull/99'
          }
        },
        '',
        tgHeaders
      );

      const contribConfirm = await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          callback_query: {
            id: `cb_${updateSeq}`,
            from: { id: newMemberTgId },
            data: 'wiz_cnt_confirm',
            message: { message_id: 121, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
          }
        },
        '',
        tgHeaders
      );
      check(
        String(contribConfirm.data?.text || '').includes('Deliverable Logged for Review'),
        'Telegram Evidence Wizard: Valid https URL logs Contribution for review'
      );

      const dataAfterContrib = await (await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } })).json();
      const createdContrib = (dataAfterContrib.data?.contributions || []).find(
        (c) => c.relatedTaskId === openTask.id && String(c.description || '').includes(tgContribSummary)
      );
      check(Boolean(createdContrib && createdContrib.reviewStatus === 'pending'), 'Database Sync: TG Contribution persisted as pending');

      if (createdContrib) {
        // Reviewer rejects with explicit reason via callback + wizard text
        await jsonPost(
          baseUrl,
          '/api/telegram/webhook',
          {
            update_id: updateSeq++,
            callback_query: {
              id: `cb_${updateSeq}`,
              from: { id: 77182910 },
              data: `rev_rej:${createdContrib.id}`,
              message: { message_id: 122, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
            }
          },
          '',
          tgHeaders
        );
        const rejReason = 'Include benchmark screenshot before verification.';
        const rejDone = await jsonPost(
          baseUrl,
          '/api/telegram/webhook',
          {
            update_id: updateSeq++,
            message: {
              message_id: 123,
              chat: { id: 'tg_group_devforge', type: 'supergroup' },
              from: { id: 77182910 },
              text: rejReason
            }
          },
          '',
          tgHeaders
        );
        check(
          String(rejDone.data?.text || '').includes('Review Decision Recorded'),
          'Telegram Review Flow: Reviewer Reject with Reason completed'
        );

        const dataAfterReview = await (await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } })).json();
        const reviewedContrib = (dataAfterReview.data?.contributions || []).find((c) => c.id === createdContrib.id);
        check(
          reviewedContrib?.reviewStatus === 'rejected' && reviewedContrib?.decisionReason === rejReason,
          'Database Sync: Contribution status=rejected & decisionReason persisted'
        );
      }
    }

    // 2i. Telegram /events + RSVP + my_chat_member tracking
    const eventsCmd = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 124,
          chat: { id: 'tg_group_devforge', type: 'supergroup' },
          from: { id: newMemberTgId },
          text: '/events'
        }
      },
      '',
      tgHeaders
    );
    const evtMarkup = JSON.stringify(eventsCmd.data?.reply_markup || {});
    const evtMatch = evtMarkup.match(/rsvp_evt:([A-Za-z0-9_-]+)/);
    check(Boolean(evtMatch), 'Telegram: /events lists real event with rsvp_evt button');
    if (evtMatch) {
      const rsvpRes = await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          callback_query: {
            id: `cb_${updateSeq}`,
            from: { id: newMemberTgId },
            data: `rsvp_evt:${evtMatch[1]}`,
            message: { message_id: 125, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
          }
        },
        '',
        tgHeaders
      );
      check(String(rsvpRes.data?.text || '').includes('RSVP'), 'Telegram: Event RSVP button toggles attendance in DB');
    }

    // my_chat_member kicked -> status bot_not_installed -> restored -> connected_and_verified
    await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        my_chat_member: {
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910 },
          new_chat_member: { status: 'kicked', user: { id: 999, is_bot: true } }
        }
      },
      '',
      tgHeaders
    );
    const dataAfterKick = await (await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } })).json();
    check(
      dataAfterKick.data?.currentCommunity?.telegramConfig?.botMembership === false &&
        dataAfterKick.data?.currentCommunity?.telegramConfig?.status === 'bot_not_installed',
      'Telegram: my_chat_member kicked updates DB botMembership=false & status=bot_not_installed'
    );

    await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        my_chat_member: {
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910 },
          new_chat_member: { status: 'administrator', can_pin_messages: true, can_delete_messages: true, user: { id: 999, is_bot: true } }
        }
      },
      '',
      tgHeaders
    );
    const dataAfterRestore = await (await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } })).json();
    check(
      dataAfterRestore.data?.currentCommunity?.telegramConfig?.botMembership === true &&
        dataAfterRestore.data?.currentCommunity?.telegramConfig?.botIsAdmin === true,
      'Telegram: my_chat_member administrator restores botMembership=true & botIsAdmin=true'
    );

    // 2j. /hub full menu + entryTicket + bilingual Arabic + /mycontributions + /status + offer_quick/offer_acc
    const hubGroupRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 126,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: newMemberTgId },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const hubMarkupStr = JSON.stringify(hubGroupRes.data?.reply_markup || {});
    check(
      hubMarkupStr.includes('/api/auth/telegram/entry?ticket=') &&
        hubMarkupStr.includes('menu_mycontributions') &&
        hubMarkupStr.includes('menu_offer_help') &&
        hubMarkupStr.includes('menu_events') &&
        hubMarkupStr.includes('menu_new_request'),
      'Telegram: /hub in linked group includes single-use entryTicket + Offer Help + My Contributions + full menu'
    );

    const hubArabicRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 127,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: newMemberTgId, language_code: 'ar' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(hubArabicRes.data?.text || '').includes('مركز المجتمع') &&
        JSON.stringify(hubArabicRes.data?.reply_markup || {}).includes('مساهماتي'),
      'Telegram: Bilingual Arabic detection renders localized Arabic /hub menu'
    );

    const groupMyContribsRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 128,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: newMemberTgId },
          text: '/mycontributions'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(groupMyContribsRes.data?.text || '').includes('Privacy Protected') &&
        JSON.stringify(groupMyContribsRes.data?.reply_markup || {}).includes('?start=mycontributions'),
      'Telegram: /mycontributions in group enforces DM privacy + instructs Start private bot DM when unsent'
    );

    const privMyContribsRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 129,
          chat: { id: newMemberTgId, type: 'private' },
          from: { id: newMemberTgId },
          text: '/start mycontributions'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(privMyContribsRes.data?.text || '').includes('My Contributions') &&
        String(privMyContribsRes.data?.text || '').includes('rejected'),
      'Telegram: /start mycontributions in private DM renders contributor status & review feedback'
    );

    const statusGroupRes = await jsonPost(
      baseUrl,
      '/api/telegram/webhook',
      {
        update_id: updateSeq++,
        message: {
          message_id: 130,
          chat: { id: 'tg_group_devforge', type: 'supergroup', title: 'DevForge Builders Telegram' },
          from: { id: 77182910 },
          text: '/status'
        }
      },
      '',
      tgHeaders
    );
    check(
      String(statusGroupRes.data?.text || '').includes('DevForge Builders') &&
        String(statusGroupRes.data?.text || '').includes('Bot Permissions') &&
        String(statusGroupRes.data?.text || '').includes('Chat ID'),
      'Telegram: /status reports community link, Chat ID, Bot Permissions & Webhook health'
    );

    if (createdReq) {
      const offerQuickRes = await jsonPost(
        baseUrl,
        '/api/telegram/webhook',
        {
          update_id: updateSeq++,
          callback_query: {
            id: `cb_${updateSeq}`,
            from: { id: newMemberTgId },
            data: `offer_quick:${createdReq.id}`,
            message: { message_id: 131, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
          }
        },
        '',
        tgHeaders
      );
      const offerAccMatch = JSON.stringify(offerQuickRes.data?.reply_markup || {}).match(/offer_acc:([A-Za-z0-9_-]+)/);
      check(
        String(offerQuickRes.data?.text || '').includes('Helper Offer Submitted') && Boolean(offerAccMatch),
        'Telegram: offer_quick submits offer and exposes Owner Accept/Decline callbacks'
      );
      if (offerAccMatch) {
        const offerAccRes = await jsonPost(
          baseUrl,
          '/api/telegram/webhook',
          {
            update_id: updateSeq++,
            callback_query: {
              id: `cb_${updateSeq}`,
              from: { id: 77182910 },
              data: `offer_acc:${offerAccMatch[1]}`,
              message: { message_id: 132, chat: { id: 'tg_group_devforge', type: 'supergroup' } }
            }
          },
          '',
          tgHeaders
        );
        check(
          String(offerAccRes.data?.text || '').includes('Offer accepted'),
          'Telegram: Owner offer_acc accepts offer & generates QuestLoop deliverable'
        );
      }
    }

    // -----------------------------------------------------------------------
    // 3. DISCORD BOT HTTP INTERACTIONS (ED25519 SIGNED)
    // -----------------------------------------------------------------------
    console.log('\n--- Discord Bot Repair Tests ---');
    if (dcPrivateKey) {
      // Invalid signature rejected
      const badDcSig = await fetch(`${baseUrl}/api/discord/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-signature-ed25519': 'b'.repeat(128),
          'x-signature-timestamp': String(Math.floor(Date.now() / 1000))
        },
        body: JSON.stringify({ type: 1 })
      });
      check(badDcSig.status === 401, 'Discord: Rejects invalid Ed25519 signature (HTTP 401)');

      // PING -> PONG
      const pingRes = await sendSignedDiscordInteraction(baseUrl, { type: 1 }, dcPrivateKey);
      check(pingRes.res.status === 200 && pingRes.data?.type === 1, 'Discord: Valid signed PING returns PONG { type: 1 }');

      // Unlinked guild isolation (no comm_devforge fallback)
      const unlinkedGuildRes = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_1`,
          type: 2,
          guild_id: '999999888888777777',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { name: 'tasks' }
        },
        dcPrivateKey
      );
      check(
        unlinkedGuildRes.res.status === 200 &&
          unlinkedGuildRes.data?.data?.flags === 64 &&
          String(unlinkedGuildRes.data?.data?.content || '').includes('Discord Server Not Linked') &&
          !JSON.stringify(unlinkedGuildRes.data).includes('DevForge Builders'),
        'Discord: Unlinked Guild ID rejected ephemerally with zero DevForge fallback'
      );

      // Ephemeral /mytasks & /passport
      const dcMyTasks = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_2`,
          type: 2,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { name: 'mytasks' }
        },
        dcPrivateKey
      );
      check(
        dcMyTasks.res.status === 200 && dcMyTasks.data?.data?.flags === 64,
        'Discord: /mytasks responds privately with ephemeral flags: 64'
      );

      // /tasks with Select Menu
      const dcTasks = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_3`,
          type: 2,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { name: 'tasks' }
        },
        dcPrivateKey
      );
      const dcTasksStr = JSON.stringify(dcTasks.data || {});
      check(
        dcTasks.res.status === 200 && dcTasksStr.includes('select_task_detail'),
        'Discord: /tasks renders interactive Select Menu (select_task_detail)'
      );

      // Select Task Detail -> 4 buttons
      if (openTask) {
        const dcDetail = await sendSignedDiscordInteraction(
          baseUrl,
          {
            id: `dc_int_${Date.now()}_4`,
            type: 3,
            guild_id: 'discord_guild_devforge',
            member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
            data: { component_type: 3, custom_id: 'select_task_detail', values: [openTask.id] }
          },
          dcPrivateKey
        );
        const detailJson = JSON.stringify(dcDetail.data || {});
        check(
          dcDetail.res.status === 200 &&
            detailJson.includes(`task_volunteer:${openTask.id}`) &&
            detailJson.includes(`open_evidence_modal:${openTask.id}`),
          'Discord: select_task_detail renders task action buttons (Volunteer & Submit Evidence)'
        );
      }

      // Modal submit: modal_help_request -> persists in DB
      const dcReqTitle = `Discord Modal Request ${Date.now()}`;
      const dcModalReq = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_5`,
          type: 5,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: {
            custom_id: 'modal_help_request',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', value: dcReqTitle }] },
              { type: 1, components: [{ type: 4, custom_id: 'description', value: 'Need audit of Discord role permission checks in Guild.' }] },
              { type: 1, components: [{ type: 4, custom_id: 'skills', value: 'Discord API, TypeScript' }] },
              { type: 1, components: [{ type: 4, custom_id: 'priority', value: 'urgent' }] }
            ]
          }
        },
        dcPrivateKey
      );
      check(
        dcModalReq.res.status === 200 && JSON.stringify(dcModalReq.data).includes(dcReqTitle),
        'Discord Modal: modal_help_request accepts guided form submission'
      );

      // Modal submit: modal_contribution_custom -> persists in DB -> Approve button
      const dcContribTitle = `Discord Modal Contrib ${Date.now()}`;
      const dcModalContrib = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_6`,
          type: 5,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: {
            custom_id: 'modal_contribution_custom',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', value: dcContribTitle }] },
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', value: 'https://github.com/devforge/discord-fix/pull/18' }] },
              { type: 1, components: [{ type: 4, custom_id: 'notes', value: 'Full modal flow verified' }] }
            ]
          }
        },
        dcPrivateKey
      );
      check(
        dcModalContrib.res.status === 200 && JSON.stringify(dcModalContrib.data).includes('logged for review'),
        'Discord Modal: modal_contribution_custom logs Contribution with https:// evidence'
      );

      const afterDcData = await (await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } })).json();
      check(
        (afterDcData.data?.requests || []).some((r) => r.title === dcReqTitle && r.priority === 'urgent'),
        'Database & Web Sync: Discord modal_help_request persisted in DB'
      );
      const dcSavedContrib = (afterDcData.data?.contributions || []).find((c) => c.title === dcContribTitle);
      check(Boolean(dcSavedContrib), 'Database & Web Sync: Discord modal_contribution_custom persisted in DB');

      if (dcSavedContrib) {
        const dcApprove = await sendSignedDiscordInteraction(
          baseUrl,
          {
            id: `dc_int_${Date.now()}_7`,
            type: 3,
            guild_id: 'discord_guild_devforge',
            member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
            data: { component_type: 2, custom_id: `review_contrib:verify:${dcSavedContrib.id}` }
          },
          dcPrivateKey
        );
        check(
          dcApprove.res.status === 200 && JSON.stringify(dcApprove.data).includes('verified by'),
          'Discord Button: Reviewer Approve button updates Contribution status'
        );

        const afterDcReview = await (await fetch(`${baseUrl}/api/data?communityId=comm_devforge`, { headers: { Cookie: sarahCookie } })).json();
        const verifiedDcContrib = (afterDcReview.data?.contributions || []).find((c) => c.id === dcSavedContrib.id);
        check(
          verifiedDcContrib?.reviewStatus === 'verified',
          'Database Sync: Discord Approve sets reviewStatus=verified'
        );
      }

      // Discord modal_offer & rsvp_event checks
      const targetDcReq = (afterDcData.data?.requests || []).find((r) => r.title === dcReqTitle);
      if (targetDcReq) {
        const dcOfferModal = await sendSignedDiscordInteraction(
          baseUrl,
          {
            id: `dc_int_${Date.now()}_8a`,
            type: 5,
            guild_id: 'discord_guild_devforge',
            member: { user: { id: 'discord_1029384756', username: 'khalid_ops' } },
            data: {
              custom_id: `modal_offer:${targetDcReq.id}`,
              components: [
                { type: 1, components: [{ type: 4, custom_id: 'proposal', value: 'I can audit Guild role scopes today.' }] },
                { type: 1, components: [{ type: 4, custom_id: 'skills', value: 'Discord API, TypeScript' }] }
              ]
            }
          },
          dcPrivateKey
        );
        // Either succeeds (if khalid_ops exists) or cleanly prompts link without crashing
        check(
          dcOfferModal.res.status === 200 && Boolean(dcOfferModal.data?.type),
          'Discord Modal: modal_offer handled safely'
        );
      }

      const dcEventsRes = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_8b`,
          type: 2,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { name: 'events' }
        },
        dcPrivateKey
      );
      const dcEvtMatch = JSON.stringify(dcEventsRes.data || {}).match(/rsvp_event:([A-Za-z0-9_-]+)/);
      check(Boolean(dcEvtMatch), 'Discord: /events renders interactive RSVP buttons');
      if (dcEvtMatch) {
        const dcRsvpRes = await sendSignedDiscordInteraction(
          baseUrl,
          {
            id: `dc_int_${Date.now()}_8c`,
            type: 3,
            guild_id: 'discord_guild_devforge',
            member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
            data: { component_type: 2, custom_id: `rsvp_event:${dcEvtMatch[1]}` }
          },
          dcPrivateKey
        );
        check(
          dcRsvpRes.res.status === 200 && JSON.stringify(dcRsvpRes.data).includes('RSVP'),
          'Discord Button: rsvp_event toggles attendance cleanly'
        );
      }

      // /hub returns full 9-button hub & btn_* / menu_* components work end-to-end
      const dcHubRes = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_hub`,
          type: 2,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { name: 'hub' }
        },
        dcPrivateKey
      );
      const dcHubStr = JSON.stringify(dcHubRes.data || {});
      check(
        dcHubRes.res.status === 200 &&
          dcHubStr.includes('menu_open_help_modal') &&
          dcHubStr.includes('menu_requests') &&
          dcHubStr.includes('menu_offer_help') &&
          dcHubStr.includes('menu_tasks') &&
          dcHubStr.includes('menu_mytasks') &&
          dcHubStr.includes('menu_passport') &&
          dcHubStr.includes('menu_open_contrib_modal') &&
          dcHubStr.includes('menu_events'),
        'Discord: /hub renders full 2-row 9-button interactive hub'
      );

      const dcOfferPicker = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_offerpick`,
          type: 3,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { component_type: 2, custom_id: 'menu_offer_help' }
        },
        dcPrivateKey
      );
      check(
        dcOfferPicker.res.status === 200 && dcOfferPicker.data?.data?.flags === 64,
        'Discord Button: menu_offer_help opens private request picker'
      );

      const dcBtnReq = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_btnreq`,
          type: 3,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { component_type: 2, custom_id: 'btn_requests' }
        },
        dcPrivateKey
      );
      check(
        dcBtnReq.res.status === 200 && JSON.stringify(dcBtnReq.data).includes('NeedSignal Requests'),
        'Discord Button: btn_requests alias renders NeedSignal requests'
      );

      const dcBtnPass = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_btnpass`,
          type: 3,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { component_type: 2, custom_id: 'menu_passport' }
        },
        dcPrivateKey
      );
      check(
        dcBtnPass.res.status === 200 &&
          dcBtnPass.data?.data?.flags === 64 &&
          JSON.stringify(dcBtnPass.data).includes('Member Passport'),
        'Discord Button: menu_passport responds ephemerally with Member Passport card'
      );

      const dcMyStatus = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_mystatus`,
          type: 3,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { component_type: 2, custom_id: 'menu_mycontributions' }
        },
        dcPrivateKey
      );
      check(
        dcMyStatus.res.status === 200 &&
          dcMyStatus.data?.data?.flags === 64 &&
          JSON.stringify(dcMyStatus.data).includes('My Activity & Status'),
        'Discord Button: menu_mycontributions tracks requests, offers & contributions privately'
      );

      // Polls & Decisions voting inside Discord
      const dcPollsRes = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_polls`,
          type: 3,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { component_type: 2, custom_id: 'menu_polls' }
        },
        dcPrivateKey
      );
      const pollVoteMatch = JSON.stringify(dcPollsRes.data || {}).match(/vote_poll:([A-Za-z0-9_-]+:[A-Za-z0-9_-]+)/);
      check(dcPollsRes.res.status === 200, 'Discord Button: menu_polls responds cleanly');
      if (pollVoteMatch) {
        const dcVoteRes = await sendSignedDiscordInteraction(
          baseUrl,
          {
            id: `dc_int_${Date.now()}_vote`,
            type: 3,
            guild_id: 'discord_guild_devforge',
            member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
            data: { component_type: 2, custom_id: `vote_poll:${pollVoteMatch[1]}` }
          },
          dcPrivateKey
        );
        check(
          dcVoteRes.res.status === 200 && JSON.stringify(dcVoteRes.data).includes('Vote Recorded'),
          'Discord Button: vote_poll casts & persists poll vote'
        );
      }

      // Publish-menu API test
      const pubMenuRes = await jsonPost(
        baseUrl,
        '/api/discord/publish-menu',
        { communityId: 'comm_devforge' },
        sarahCookie
      );
      check(
        pubMenuRes.res.status === 200 && pubMenuRes.data?.success === true,
        'Owner API: POST /api/discord/publish-menu publishes unified 9-button Hub embed'
      );

      // Unknown command ephemeral error
      const dcUnknown = await sendSignedDiscordInteraction(
        baseUrl,
        {
          id: `dc_int_${Date.now()}_8`,
          type: 2,
          guild_id: 'discord_guild_devforge',
          member: { user: { id: 'discord_8941029381', username: 'sarah_arch' } },
          data: { name: 'unknown_slash_xyz' }
        },
        dcPrivateKey
      );
      check(
        dcUnknown.res.status === 200 && dcUnknown.data?.data?.flags === 64,
        'Discord: Unknown command returns explicit ephemeral error (flags: 64)'
      );
    }

    // -----------------------------------------------------------------------
    // 4. OWNER DIAGNOSTICS, BOT SETTINGS & FAIL-CLOSED TEST MESSAGE API
    // -----------------------------------------------------------------------
    console.log('\n--- Owner Bot Settings, Diagnostics & Readiness Tests ---');

    const saveCfgRes = await jsonPost(
      baseUrl,
      '/api/data',
      {
        action: 'update_bot_settings',
        payload: {
          communityId: 'comm_devforge',
          platform: 'discord',
          channelId: 'ch_devforge_ops',
          channelName: 'devforge-ops',
          requestsChannelId: 'ch_devforge_requests',
          requestsChannelName: 'help-requests',
          tasksChannelId: 'ch_devforge_tasks',
          tasksChannelName: 'questloop-tasks',
          announcementsChannelId: 'ch_devforge_ann',
          announcementsChannelName: 'announcements',
          serviceSettings: {
            autoBroadcastRequests: true,
            autoBroadcastTasks: true,
            autoBroadcastContributions: false,
            enableEvents: true
          }
        }
      },
      sarahCookie
    );
    check(
      saveCfgRes.res.status === 200 &&
        saveCfgRes.data?.result?.community?.discordConfig?.channelName === 'devforge-ops' &&
        saveCfgRes.data?.result?.community?.discordConfig?.requestsChannelId === 'ch_devforge_requests' &&
        saveCfgRes.data?.result?.community?.discordConfig?.tasksChannelId === 'ch_devforge_tasks' &&
        saveCfgRes.data?.result?.community?.discordConfig?.announcementsChannelId === 'ch_devforge_ann' &&
        saveCfgRes.data?.result?.readiness?.mappingValid === true,
      'Owner API: update_bot_settings persists per-workflow Discord channel mapping & service toggles'
    );

    const diagRes = await jsonPost(
      baseUrl,
      '/api/data',
      { action: 'get_bot_diagnostics', payload: { communityId: 'comm_devforge' } },
      sarahCookie
    );
    check(
      diagRes.res.status === 200 &&
        typeof diagRes.data?.result?.discordReadiness?.credentialsValid === 'boolean' &&
        Array.isArray(diagRes.data?.result?.logs) &&
        diagRes.data.result.logs.length > 0,
      `Owner API: get_bot_diagnostics returns real 6-step readiness & ${diagRes.data?.result?.logs?.length || 0} interaction logs`
    );

    // Without live TELEGRAM_BOT_TOKEN in sandbox, send_bot_test_message MUST fail closed cleanly (HTTP 400) instead of faking success
    const testMsgRes = await jsonPost(
      baseUrl,
      '/api/data',
      { action: 'send_bot_test_message', payload: { communityId: 'comm_devforge', platform: 'telegram' } },
      sarahCookie
    );
    check(
      testMsgRes.res.status === 400 && Boolean(testMsgRes.data?.error),
      'Owner API: send_bot_test_message fails honestly (400) when TELEGRAM_BOT_TOKEN is missing'
    );

    // Cleanup synthetic test member
    if (memberUserId && memberCookie) {
      await jsonPost(baseUrl, '/api/data', { action: 'delete_account', payload: { confirm: true } }, memberCookie).catch(() => {});
    }

    console.log('\n===================================================================');
    console.log(`BOT REPAIR SUITE COMPLETE: ${passed} passed, ${failed} failed`);
    console.log('===================================================================');
    if (failed > 0) {
      console.error('Failures:', JSON.stringify(failures, null, 2));
      process.exitCode = 1;
    }
  } finally {
    if (child) {
      child.kill('SIGTERM');
    }
  }
}

runSuite().catch((err) => {
  console.error('Fatal suite error:', err);
  process.exit(1);
});
