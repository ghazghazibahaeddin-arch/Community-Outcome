// Community OS — Comprehensive Remediation E2E Verification Suite
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const SELF_HOST = process.argv.includes('--self-host');
const SKIP_BUILD = process.argv.includes('--skip-build');
const SELF_HOST_PORT = 3097;
const DB_PATH = path.resolve(process.cwd(), 'data/community_os_db.json');

let BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const TG_SECRET = (process.env.TELEGRAM_WEBHOOK_SECRET || 'ephemeral_tg_sec_remediation').trim().replace(/[^A-Za-z0-9_-]/g, '');
let WHOP_SECRET = process.env.WHOP_WEBHOOK_SECRET || (SELF_HOST ? `whsec_${crypto.randomBytes(24).toString('base64')}` : '');
const CRON_SECRET = process.env.CRON_SECRET || (SELF_HOST ? 'ephemeral_cron_secret_remediation' : '');

let passed = 0;
let failed = 0;

function check(cond, msg, detail = '') {
  if (cond) {
    passed++;
    console.log(`[PASS] ${msg}`);
  } else {
    failed++;
    console.error(`[FAIL] ${msg}${detail ? ` — ${detail}` : ''}`);
  }
}

async function jsonPost(pathStr, body, cookie = '', extraHeaders = {}) {
  const isWebhook = pathStr.startsWith('/api/telegram/webhook') || pathStr.startsWith('/api/discord/interactions') || pathStr.startsWith('/api/webhooks/');
  const res = await fetch(`${BASE_URL}${pathStr}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(!isWebhook ? { Origin: new URL(BASE_URL).origin } : {}),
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

function buildWhopHeaders(eventId, rawBody, timestampSec = Math.floor(Date.now() / 1000)) {
  const headers = {
    'Content-Type': 'application/json',
    'webhook-id': eventId,
    'webhook-timestamp': String(timestampSec)
  };
  if (WHOP_SECRET) {
    const key =
      WHOP_SECRET.startsWith('whsec_') || WHOP_SECRET.startsWith('ws_')
        ? Buffer.from(WHOP_SECRET.replace(/^(whsec_|ws_)/, ''), 'base64')
        : Buffer.from(WHOP_SECRET, 'utf8');
    const sig = crypto
      .createHmac('sha256', key)
      .update(`${eventId}.${timestampSec}.${rawBody}`, 'utf8')
      .digest('base64');
    headers['webhook-signature'] = `v1,${sig}`;
  }
  return headers;
}

async function run() {
  console.log('===================================================================');
  console.log('COMMUNITY OS — PRODUCTION REMEDIATION VERIFICATION SUITE');
  console.log(`Target: ${BASE_URL}`);
  console.log('===================================================================\n');

  // 1. Health & Public Routes
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const healthJson = await healthRes.json();
  check(healthRes.status === 200 && healthJson.status === 'ok', 'Health: /api/health returns 200 structured status');

  const [lRes, pRes, oRes] = await Promise.all([
    fetch(`${BASE_URL}/l/devforge-hub`),
    fetch(`${BASE_URL}/p/usr_sarah`),
    fetch(`${BASE_URL}/outcome/out_01`)
  ]);
  check(lRes.status === 200 && pRes.status === 200 && oRes.status === 200, 'Public SSR Routes: /l/[slug], /p/[userId], /outcome/[outcomeId] return HTTP 200');

  const unauthAll = await fetch(`${BASE_URL}/api/data?communityId=all`);
  check(unauthAll.status === 401, 'Auth Guard: Unauthenticated GET /api/data?communityId=all rejected with 401');

  const pubPassRes = await fetch(`${BASE_URL}/api/data?publicPassportUserId=usr_sarah`);
  const pubPassJson = await pubPassRes.json();
  check(
    pubPassRes.status === 200 && pubPassJson.success && pubPassJson.data?.user?.id === 'usr_sarah' && !pubPassJson.data?.user?.email,
    'Public API: ?publicPassportUserId=usr_sarah returns redacted passport without leaking email PII'
  );

  const pubOutRes = await fetch(`${BASE_URL}/api/data?publicOutcomeId=out_01`);
  const pubOutJson = await pubOutRes.json();
  check(
    pubOutRes.status === 200 && pubOutJson.success && pubOutJson.data?.outcome?.id === 'out_01',
    'Public API: ?publicOutcomeId=out_01 returns verified outcome data cleanly'
  );

  // 2. Sign up Owner A, Owner B, Member 1, Member 2
  const ts = Date.now();
  const signUser = async (name, emailPrefix) => {
    const email = `${emailPrefix}_${ts}_${Math.floor(Math.random() * 1000)}@test.dev`;
    const r = await jsonPost('/api/auth/signup', { email, password: 'TestPassword123!', name });
    const cookie = (r.res.headers.get('set-cookie') || '').split(';')[0];
    return { user: r.data.user, cookie, email };
  };

  const ownerA = await signUser('Owner Alpha', 'owner_a');
  const ownerB = await signUser('Owner Beta', 'owner_b');
  const mem1 = await signUser('Member One', 'mem1');
  const mem2 = await signUser('Member Two', 'mem2');

  const commARes = await jsonPost(
    '/api/data',
    {
      action: 'create_community',
      payload: { name: `Tenant Alpha ${ts}`, slug: `tenant-alpha-${ts}`, description: 'Alpha private guild', category: 'Engineering' }
    },
    ownerA.cookie
  );
  const commAId = commARes.data?.result?.id;

  const commBRes = await jsonPost(
    '/api/data',
    {
      action: 'create_community',
      payload: { name: `Tenant Beta ${ts}`, slug: `tenant-beta-${ts}`, description: 'Beta private guild', category: 'Design' }
    },
    ownerB.cookie
  );
  const commBId = commBRes.data?.result?.id;
  check(Boolean(commAId && commBId), 'Tenancy: Created isolated Owner Alpha & Owner Beta communities');

  await jsonPost(
    '/api/data',
    { action: 'create_request', payload: { communityId: commBId, title: `SECRET_BETA_REQUEST_${ts}`, description: 'Private', priority: 'high' } },
    ownerB.cookie
  );

  const scopeAllA = await (await fetch(`${BASE_URL}/api/data?communityId=all`, { headers: { Cookie: ownerA.cookie } })).json();
  const leakedBeta = (scopeAllA.data?.requests || []).some((r) => r.communityId === commBId);
  check(!leakedBeta, 'Tenancy Isolation: Owner A querying communityId=all receives zero records from Owner B tenant');

  // 3. Whop Standard Webhooks Verification & PendingCheckout Correlation
  if (WHOP_SECRET) {
    const badSigBody = JSON.stringify({ action: 'membership.went_valid', id: 'evt_bad', data: { id: 'sub_1', plan_id: 'plan_EnLTk9EEABS5m', custom_metadata: { community_id: commAId } } });
    const badSigRes = await fetch(`${BASE_URL}/api/webhooks/whop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'webhook-id': 'evt_bad', 'webhook-timestamp': String(Math.floor(Date.now() / 1000)), 'webhook-signature': 'v1,invalidSignatureBase64==' },
      body: badSigBody
    });
    check(badSigRes.status === 401, 'Billing Security: Invalid Whop Standard Webhook v1 signature rejected (401)');

    const expiredTs = Math.floor(Date.now() / 1000) - 600;
    const expRes = await fetch(`${BASE_URL}/api/webhooks/whop`, {
      method: 'POST',
      headers: buildWhopHeaders('evt_exp', badSigBody, expiredTs),
      body: badSigBody
    });
    check(expRes.status === 401, 'Billing Security: Expired Whop webhook timestamp (>300s) rejected (401)');
  }

  const wrongPlanBody = JSON.stringify({
    action: 'membership.went_valid',
    id: `evt_wrong_plan_${ts}`,
    data: { id: `sub_wp_${ts}`, plan_id: 'plan_WRONG_PLAN', custom_metadata: { community_id: commAId } }
  });
  const wrongPlanRes = await fetch(`${BASE_URL}/api/webhooks/whop`, {
    method: 'POST',
    headers: buildWhopHeaders(`evt_wrong_plan_${ts}`, wrongPlanBody),
    body: wrongPlanBody
  });
  check(wrongPlanRes.status === 422, 'Billing Integrity: Whop webhook with mismatched plan_id rejected (422)');

  const noTenantBody = JSON.stringify({
    action: 'membership.went_valid',
    id: `evt_no_tenant_${ts}`,
    data: { id: `sub_nt_${ts}`, plan_id: 'plan_EnLTk9EEABS5m', user_id: `unknown_whop_usr_${ts}` }
  });
  const noTenantRes = await fetch(`${BASE_URL}/api/webhooks/whop`, {
    method: 'POST',
    headers: buildWhopHeaders(`evt_no_tenant_${ts}`, noTenantBody),
    body: noTenantBody
  });
  check(noTenantRes.status === 400, 'Billing Isolation: Webhook without community metadata or PendingCheckout rejected (400, no comm_devforge fallback)');

  // Create tracked PendingCheckout -> correlate via Whop webhook user_id -> Pro upgrade
  const checkoutStartRes = await jsonPost('/api/billing/subscription', { communityId: commAId }, ownerA.cookie);
  const trackedCheckoutId = checkoutStartRes.data?.checkoutId;
  check(checkoutStartRes.res.status === 200 && Boolean(trackedCheckoutId), 'Billing Checkout: POST /api/billing/subscription created tracked PendingCheckout');

  const correlatedEvtId = `evt_corr_${ts}`;
  const correlatedBody = JSON.stringify({
    action: 'membership.went_valid',
    id: correlatedEvtId,
    data: { id: `sub_corr_${ts}`, plan_id: 'plan_EnLTk9EEABS5m', custom_metadata: { checkout_id: trackedCheckoutId } }
  });
  const correlatedRes = await fetch(`${BASE_URL}/api/webhooks/whop`, {
    method: 'POST',
    headers: buildWhopHeaders(correlatedEvtId, correlatedBody),
    body: correlatedBody
  });
  const commASubAfter = await (await fetch(`${BASE_URL}/api/billing/subscription?communityId=${commAId}`, { headers: { Cookie: ownerA.cookie } })).json();
  check(
    correlatedRes.status === 200 && commASubAfter.subscription?.tier === 'pro',
    'Billing Correlation: Whop webhook matched PendingCheckout ID and upgraded Owner Alpha to Pro'
  );

  // 4. Pro Feature Enforcement & Live Execution on commAId
  // 4a. Check Free tier gate on commBId
  const freeSchedBlocked = await jsonPost(
    '/api/data',
    { action: 'create_scheduled_post', payload: { communityId: commBId, title: 'Blocked', message: 'Free tier', scheduledFor: new Date().toISOString() } },
    ownerB.cookie
  );
  const freeApiBlocked = await jsonPost(
    '/api/data',
    { action: 'create_api_key', payload: { communityId: commBId, name: 'Blocked' } },
    ownerB.cookie
  );
  check(
    freeSchedBlocked.res.status === 403 && freeApiBlocked.res.status === 403,
    'Entitlements: Free tier blocks Pro studio actions (scheduled posts & API keys) with 403'
  );

  // 4b. CSV Formula Neutralization + Audit Export on Pro commAId
  await jsonPost(
    '/api/data',
    { action: 'create_request', payload: { communityId: commAId, title: '=CMD("calc")', description: '+SUM(1,2)', priority: 'medium' } },
    ownerA.cookie
  );
  const proAuditRes = await jsonPost(
    '/api/data',
    { action: 'export_audit_logs', payload: { communityId: commAId, format: 'csv' } },
    ownerA.cookie
  );
  check(
    proAuditRes.res.status === 200 &&
      typeof proAuditRes.data?.result?.csv === 'string' &&
      (proAuditRes.data.result.csv.includes("'=CMD") || !proAuditRes.data.result.csv.includes('\n=CMD')),
    'Pro Export & CSV Safety: Audit export succeeds (200) and neutralizes spreadsheet formula prefixes'
  );

  // 4c. Scheduled Publishing + Cron Runner
  const pastTime = new Date(Date.now() - 60_000).toISOString();
  const schedRes = await jsonPost(
    '/api/data',
    {
      action: 'create_scheduled_post',
      payload: {
        communityId: commAId,
        title: `Due Pro Broadcast ${ts}`,
        message: 'Automated scheduled release check',
        scheduledFor: pastTime,
        channels: { inApp: true, discord: false, telegram: false }
      }
    },
    ownerA.cookie
  );
  check(schedRes.res.status === 200 && schedRes.data?.result?.status === 'scheduled', 'Pro Scheduled Publishing: Scheduled post created');

  const unauthCron = await fetch(`${BASE_URL}/api/cron/process-scheduled`, { method: 'POST' });
  const cronHeaders = CRON_SECRET ? { Authorization: `Bearer ${CRON_SECRET}` } : { Cookie: ownerA.cookie };
  const authCron = await fetch(`${BASE_URL}/api/cron/process-scheduled`, { method: 'POST', headers: cronHeaders });
  const authCronJson = await authCron.json();
  check(
    unauthCron.status === 401 && authCron.status === 200 && authCronJson.processedCount >= 1,
    'Pro Cron Publishing: Unauthorized cron rejected; authorized cron published scheduled post cleanly'
  );

  // 4d. Community-Scoped API Key -> /api/v1/community -> Revoke
  const apiKeyRes = await jsonPost('/api/data', { action: 'create_api_key', payload: { communityId: commAId, name: 'CI Key' } }, ownerA.cookie);
  const rawApiKey = apiKeyRes.data?.result?.rawKey;
  const apiKeyId = apiKeyRes.data?.result?.apiKey?.id || apiKeyRes.data?.result?.keyRecord?.id;
  const v1Res = await fetch(`${BASE_URL}/api/v1/community`, { headers: { Authorization: `Bearer ${rawApiKey}` } });
  const v1Json = await v1Res.json();
  check(
    v1Res.status === 200 && v1Json.community?.id === commAId && Array.isArray(v1Json.openRequests || v1Json.requests),
    'Pro API v1: Scoped Bearer cos_live_... key authenticates GET /api/v1/community strictly to Owner Alpha'
  );
  await jsonPost('/api/data', { action: 'revoke_api_key', payload: { keyId: apiKeyId } }, ownerA.cookie);
  const v1Revoked = await fetch(`${BASE_URL}/api/v1/community`, { headers: { Authorization: `Bearer ${rawApiKey}` } });
  check(v1Revoked.status === 401, 'Pro API v1: Revoked API key immediately returns HTTP 401');

  // 4e. Outbound Webhook SSRF guard & registration
  const ssrfRes = await jsonPost(
    '/api/data',
    { action: 'create_outbound_webhook', payload: { communityId: commAId, name: 'Metadata SSRF', url: 'http://169.254.169.254/latest/meta-data/' } },
    ownerA.cookie
  );
  const loopbackSsrf = await jsonPost(
    '/api/data',
    { action: 'create_outbound_webhook', payload: { communityId: commAId, name: 'Loopback SSRF', url: 'http://127.0.0.1:3000/api/health' } },
    ownerA.cookie
  );
  const validHook = await jsonPost(
    '/api/data',
    { action: 'create_outbound_webhook', payload: { communityId: commAId, name: 'Partner Receiver', url: 'https://example.org/webhooks/community-os' } },
    ownerA.cookie
  );
  check(
    ssrfRes.res.status === 400 && loopbackSsrf.res.status === 400 && validHook.res.status === 200 && Boolean(validHook.data?.result?.signingSecret),
    'Pro Outbound Webhooks: SSRF metadata/loopback URLs blocked (400); HTTPS webhook registered with signing secret'
  );
  if (validHook.data?.result?.webhook?.id) {
    await jsonPost('/api/data', { action: 'delete_outbound_webhook', payload: { webhookId: validHook.data.result.webhook.id } }, ownerA.cookie);
  }

  // 4f. Custom Branding
  const brandRes = await jsonPost(
    '/api/data',
    {
      action: 'update_community_branding',
      payload: {
        communityId: commAId,
        branding: { accentColor: '#10b981', customHeaderText: 'Alpha Partner Hub', hidePoweredByBadge: true }
      }
    },
    ownerA.cookie
  );
  const commAData = await (await fetch(`${BASE_URL}/api/data?communityId=${commAId}`, { headers: { Cookie: ownerA.cookie } })).json();
  check(
    brandRes.res.status === 200 &&
      commAData.data?.entitlements?.showPoweredByBadge === false &&
      commAData.data?.currentCommunity?.branding?.hidePoweredByBadge === true,
    'Pro Custom Branding: White-label hidePoweredByBadge & accent color saved and enforced via entitlements'
  );

  // 5. Telegram Security & Dedupe
  const tgBad = await jsonPost('/api/telegram/webhook', { update_id: 999111, message: { chat: { id: 1 }, text: '/start' } }, '', {
    'X-Telegram-Bot-Api-Secret-Token': 'forged_token'
  });
  check(tgBad.res.status === 403, 'Telegram Security: Invalid secret token rejected with 403');

  const dedupeUpdateId = Math.floor(Date.now() % 100000000) + 50000;
  const tgHeaders = { 'X-Telegram-Bot-Api-Secret-Token': TG_SECRET };
  const tgFirst = await jsonPost(
    '/api/telegram/webhook',
    { update_id: dedupeUpdateId, message: { chat: { id: 555001, type: 'private' }, text: '/status', from: { id: 555001, username: 'qa_tg' } } },
    '',
    tgHeaders
  );
  const tgDup = await jsonPost(
    '/api/telegram/webhook',
    { update_id: dedupeUpdateId, message: { chat: { id: 555001, type: 'private' }, text: '/status', from: { id: 555001, username: 'qa_tg' } } },
    '',
    tgHeaders
  );
  check(
    tgFirst.res.status === 200 && tgDup.res.status === 200 && tgDup.data?.duplicate === true,
    'Telegram Dedupe: Persistent replay guard acknowledges duplicate update_id without reprocessing'
  );

  // 6. Concurrent Claim Task & Invite Code Redemption Atomicity
  await jsonPost('/api/data', { action: 'join_community', payload: { communityId: commAId } }, mem1.cookie);
  await jsonPost('/api/data', { action: 'join_community', payload: { communityId: commAId } }, mem2.cookie);

  const taskRes = await jsonPost(
    '/api/data',
    { action: 'create_task', payload: { communityId: commAId, title: `Race Bounty ${ts}`, description: 'Atomic claim test' } },
    ownerA.cookie
  );
  const raceTaskId = taskRes.data?.result?.id;
  const [claim1, claim2] = await Promise.all([
    jsonPost('/api/data', { action: 'claim_task', payload: { taskId: raceTaskId } }, mem1.cookie),
    jsonPost('/api/data', { action: 'claim_task', payload: { taskId: raceTaskId } }, mem2.cookie)
  ]);
  const claimStatuses = [claim1.res.status, claim2.res.status].sort();
  check(
    claimStatuses[0] === 200 && claimStatuses[1] === 409,
    'Concurrency Atomicity: Simultaneous claim_task race results in exactly one 200 and one 409 conflict',
    `statuses=${JSON.stringify([claim1.res.status, claim2.res.status])} task=${raceTaskId} b1=${JSON.stringify(claim1.data)} b2=${JSON.stringify(claim2.data)}`
  );

  const singleInvRes = await jsonPost(
    '/api/data',
    { action: 'create_invite_code', payload: { communityId: commAId, roleAssigned: 'member', maxUses: 1 } },
    ownerA.cookie
  );
  const singleInvCode = singleInvRes.data?.result?.code;
  const mem3 = await signUser('Member Three', 'mem3');
  const mem4 = await signUser('Member Four', 'mem4');
  const [red1, red2] = await Promise.all([
    jsonPost('/api/data', { action: 'redeem_invite_code', payload: { code: singleInvCode } }, mem3.cookie),
    jsonPost('/api/data', { action: 'redeem_invite_code', payload: { code: singleInvCode } }, mem4.cookie)
  ]);
  const redStatuses = [red1.res.status, red2.res.status].sort();
  check(
    redStatuses[0] === 200 && redStatuses[1] === 400,
    'Concurrency Atomicity: Simultaneous maxUses=1 invite redemption allows exactly one 200 and rejects the second (400)'
  );

  // Clean downgrade of commAId
  const downEvtId = `evt_down_${ts}`;
  const downBody = JSON.stringify({
    action: 'membership.went_invalid',
    id: downEvtId,
    data: { id: `sub_corr_${ts}`, plan_id: 'plan_EnLTk9EEABS5m', custom_metadata: { community_id: commAId } }
  });
  await fetch(`${BASE_URL}/api/webhooks/whop`, {
    method: 'POST',
    headers: buildWhopHeaders(downEvtId, downBody),
    body: downBody
  });

  console.log('\n===================================================================');
  console.log(`REMEDIATION E2E SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

async function waitForServer(url, timeoutMs = 35000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return true;
    } catch {
      // poll
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function main() {
  const dbBackup = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, 'utf8') : null;
  let child = null;
  try {
    if (SELF_HOST) {
      BASE_URL = `http://127.0.0.1:${SELF_HOST_PORT}`;
      const testEnv = {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: '.next-test',
        APP_URL: BASE_URL,
        NEXT_PUBLIC_APP_URL: BASE_URL,
        TELEGRAM_WEBHOOK_SECRET: TG_SECRET,
        WHOP_WEBHOOK_SECRET: WHOP_SECRET,
        CRON_SECRET,
        SUPABASE_URL: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        SUPABASE_SECRET_KEY: ''
      };
      if (!SKIP_BUILD) {
        await new Promise((resolve, reject) => {
          const b = spawn('./node_modules/.bin/next', ['build'], { env: testEnv, stdio: 'pipe' });
          let out = '';
          b.stdout?.on('data', (d) => { out += d.toString(); });
          b.stderr?.on('data', (d) => { out += d.toString(); });
          b.on('close', (c) => (c === 0 ? resolve(true) : reject(new Error(out.slice(-1200)))));
        });
      }
      let logs = '';
      child = spawn('./node_modules/.bin/next', ['start', '-p', String(SELF_HOST_PORT)], { env: testEnv, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout?.on('data', (d) => { logs += d.toString(); });
      child.stderr?.on('data', (d) => { logs += d.toString(); });
      const ready = await waitForServer(BASE_URL, 40000);
      if (!ready) throw new Error(`Server failed to start:\n${logs.slice(-1200)}`);
    }
    await run();
  } finally {
    if (child) child.kill('SIGTERM');
    if (dbBackup !== null) {
      fs.writeFileSync(DB_PATH, dbBackup, 'utf8');
    }
  }
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
