// Verification Suite: Master Execution Prompt Hardening & Customer-Readiness Checks
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NextRequest } from 'next/server';
import { getDatabase, saveDatabase, dbOperations } from '../lib/db/store.ts';
import {
  validateOutboundWebhookUrl,
  encryptWebhookSecret,
  decryptWebhookSecret,
  deliverSignedWebhook
} from '../lib/services/outboundWebhooks.ts';
import { GET as healthGet } from '../app/api/health/route.ts';
import { GET as cronGet } from '../app/api/cron/process-scheduled/route.ts';

const DB_PATH = 'data/community_os_db.json';
const backup = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;

let passed = 0;
function pass(label) {
  passed += 1;
  console.log(`PASS ${passed}: ${label}`);
}

async function run() {
  const originalFetch = globalThis.fetch;
  try {
    // 1. Auth JSON responses must not expose raw sessionToken
    const loginSrc = fs.readFileSync('app/api/auth/login/route.ts', 'utf8');
    const signupSrc = fs.readFileSync('app/api/auth/signup/route.ts', 'utf8');
    const tgLoginSrc = fs.readFileSync('app/api/auth/telegram/login/route.ts', 'utf8');
    assert.equal(/sessionToken\s*:/.test(loginSrc), false, 'login route must not leak sessionToken');
    assert.equal(/sessionToken\s*:/.test(signupSrc), false, 'signup route must not leak sessionToken');
    assert.equal(/sessionToken\s*:/.test(tgLoginSrc), false, 'telegram login route must not leak sessionToken');
    pass('Auth routes (login, signup, telegram/login) do not leak sessionToken in JSON responses');

    // 2. reset-password checks persistDatabaseNow result and fails closed with 503
    const resetSrc = fs.readFileSync('app/api/auth/reset-password/route.ts', 'utf8');
    assert.match(resetSrc, /persistDatabaseNow/, 'reset-password must call persistDatabaseNow');
    assert.match(resetSrc, /!persistRes\.ok/, 'reset-password must inspect persistRes.ok');
    assert.match(resetSrc, /status:\s*503/, 'reset-password must return 503 when persistence fails');
    pass('reset-password verifies persistence result and fails closed with 503');

    // 3. v1/community enforces API key scope isolation, safe JSON parsing, and persistence check
    const v1Src = fs.readFileSync('app/api/v1/community/route.ts', 'utf8');
    assert.match(v1Src, /safeParseJsonBody/, 'v1/community must use safeParseJsonBody');
    assert.match(v1Src, /status:\s*403/, 'v1/community must reject cross-scope overrides with 403');
    assert.match(v1Src, /apiKey\.scopeKey/, 'v1/community must enforce apiKey.scopeKey');
    assert.match(v1Src, /!persistRes\.ok/, 'v1/community must check persistRes.ok');
    pass('v1/community enforces scopeKey isolation, safe JSON parsing, and persistence verification');

    // 4. Outbound webhook SSRF protection covers obfuscated/CGNAT/reserved/IPv6/credentials
    const blockedUrls = [
      'https://localhost/hook',
      'https://127.0.0.1/hook',
      'https://100.64.0.1/hook',
      'https://224.0.0.1/hook',
      'https://[::]/hook',
      'https://[::1]/hook',
      'https://[::ffff:127.0.0.1]/hook',
      'https://2130706433/hook',
      'https://0177.0.0.1/hook',
      'https://user:pass@example.com/hook'
    ];
    const prodEnv = { NODE_ENV: 'production' };
    for (const bad of blockedUrls) {
      const res = validateOutboundWebhookUrl(bad, prodEnv);
      assert.equal(res.valid, false, `Expected SSRF block for ${bad}`);
    }
    const good = validateOutboundWebhookUrl('https://hooks.example.com/events', prodEnv);
    assert.equal(good.valid, true, 'Valid public HTTPS URL should be allowed');
    pass('Outbound webhook URL validator blocks obfuscated IPs, CGNAT, multicast, IPv6 loopback/mapped, and credentials');

    // 5. Outbound webhook secret encryption fails closed outside test mode
    const noKeyProdEnv = {
      NODE_ENV: 'production',
      WEBHOOK_ENCRYPTION_KEY: '',
      SUPABASE_SECRET_KEY: '',
      WHOP_WEBHOOK_SECRET: '',
      DISCORD_CLIENT_SECRET: ''
    };
    assert.throws(
      () => encryptWebhookSecret('whsec_secret_123', noKeyProdEnv),
      /WEBHOOK_ENCRYPTION_KEY/,
      'encryptWebhookSecret must throw when key is unset in production'
    );
    const enc = encryptWebhookSecret('whsec_secret_123', { NODE_ENV: 'test' });
    assert.equal(decryptWebhookSecret(enc, noKeyProdEnv), null, 'decryptWebhookSecret must return null when key unset in prod');
    assert.equal(decryptWebhookSecret(enc, { NODE_ENV: 'test' }), 'whsec_secret_123', 'decrypt roundtrip works in test env');
    pass('Outbound webhook encryption fails closed without configured key outside test mode');

    // 6. Outbound webhook delivery aborts on decrypt failure (never uses ciphertext as HMAC secret) and blocks 3xx redirects
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('', { status: 302, headers: { Location: 'https://127.0.0.1/internal' } });
    };
    const decryptFailRes = await deliverSignedWebhook({
      webhookId: 'wh_test_1',
      url: 'https://hooks.example.com/events',
      encryptedOrPlainSecret: enc,
      eventType: 'task.completed',
      data: { ok: true },
      explicitEnv: noKeyProdEnv
    });
    assert.equal(decryptFailRes.success, false);
    assert.match(decryptFailRes.error || '', /decrypt/i);
    assert.equal(fetchCalls, 0, 'Must never call fetch when secret decryption fails');

    const redirectRes = await deliverSignedWebhook({
      webhookId: 'wh_test_2',
      url: 'https://hooks.example.com/events',
      encryptedOrPlainSecret: 'plain_test_secret',
      eventType: 'task.completed',
      data: { ok: true },
      explicitEnv: { NODE_ENV: 'production' }
    });
    assert.equal(redirectRes.success, false);
    assert.equal(redirectRes.statusCode, 302);
    assert.match(redirectRes.error || '', /redirect/i);
    assert.equal(fetchCalls, 1);
    pass('deliverSignedWebhook aborts on decrypt failure and blocks HTTP 3xx redirects');

    // 7. Telegram webhook releases dedupeKey and returns 502 when reply dispatch fails
    const tgWebhookSrc = fs.readFileSync('app/api/telegram/webhook/route.ts', 'utf8');
    assert.match(tgWebhookSrc, /releaseWebhookInteractionIdAsync/, 'telegram webhook must release dedupeKey on dispatch failure');
    assert.match(tgWebhookSrc, /status:\s*502/, 'telegram webhook must return 502 when reply dispatch fails');
    pass('Telegram webhook releases dedupeKey and returns 502 on reply dispatch failure');

    // 8. Cron route fails closed when CRON_SECRET is missing and NODE_ENV is omitted (Workers runtime)
    const cronReq = new NextRequest('https://example.com/api/cron/process-scheduled', { method: 'GET' });
    const prevNodeEnv = process.env.NODE_ENV;
    const prevCronSecret = process.env.CRON_SECRET;
    try {
      delete process.env.NODE_ENV;
      delete process.env.CRON_SECRET;
      const cronRes = await cronGet(cronReq, { env: { CRON_SECRET: '' } });
      assert.equal(cronRes.status, 503, `Expected 503 when NODE_ENV omitted and CRON_SECRET unset, got ${cronRes.status}`);
    } finally {
      if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
      if (prevCronSecret !== undefined) process.env.CRON_SECRET = prevCronSecret;
    }
    pass('Cron endpoint fails closed (503) when CRON_SECRET is unset and NODE_ENV is omitted');

    // 9. Agent Kits enforce paused status and requiresHumanApproval
    const nowIso = new Date().toISOString();
    const db = getDatabase();
    const commId = 'comm_mh_kits';
    db.communities = (db.communities || []).filter((c) => c.id !== commId);
    db.communities.push({
      id: commId,
      ownerId: 'usr_mh_owner',
      name: 'MH Community',
      slug: 'mh-comm',
      description: 'Master hardening test community',
      language: 'en',
      visibility: 'public',
      createdAt: nowIso,
      discordConfig: { connected: true, guildId: '9988776655', channelId: '11223344' },
      telegramConfig: { connected: true, groupId: '-10077665544', groupTitle: 'MH TG' }
    });
    db.subscriptions = (db.subscriptions || []).filter((s) => s.communityId !== commId);
    db.subscriptions.push({
      id: 'sub_mh_pro',
      communityId: commId,
      scopeKey: `community:${commId}`,
      ownerId: 'usr_mh_owner',
      tier: 'pro',
      status: 'active',
      billingProvider: 'whop',
      currentPeriodEnd: new Date(Date.now() + 30 * 86400_000).toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso
    });
    db.agentKits = (db.agentKits || []).filter((a) => !a.id.startsWith('kit_mh_'));
    db.agentKits.push(
      {
        id: 'kit_mh_paused',
        communityId: commId,
        name: 'Paused Kit',
        description: 'Must not execute',
        status: 'paused',
        requiresHumanApproval: false,
        executionCount: 0,
        actionLog: []
      },
      {
        id: 'kit_mh_approval',
        communityId: commId,
        name: 'Approval Kit',
        description: 'Requires explicit human approval',
        status: 'active',
        requiresHumanApproval: true,
        executionCount: 0,
        actionLog: []
      }
    );
    saveDatabase(db);

    assert.equal(dbOperations.executeAgentKit('kit_mh_paused', 'test run'), null, 'Paused kit must not execute');
    assert.equal(
      dbOperations.executeAgentKit('kit_mh_approval', 'unapproved run'),
      null,
      'Approval-required kit must block execution without approvedByHuman: true'
    );
    const approvedKit = dbOperations.executeAgentKit('kit_mh_approval', 'approved run', {
      approvedByHuman: true,
      actorId: 'usr_mh_owner'
    });
    assert.ok(approvedKit && approvedKit.executionCount === 1, 'Approval-required kit must execute when approvedByHuman: true');
    const dataRouteSrc = fs.readFileSync('app/api/data/route.ts', 'utf8');
    assert.match(dataRouteSrc, /human_approval_required/, 'API route must enforce human_approval_required');
    pass('executeAgentKit blocks paused kits and enforces requiresHumanApproval');

    // 10. processDueScheduledPosts atomic claim, fresh-lease skip, partially_published, retry_scheduled, failed
    const db2 = getDatabase();
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    db2.scheduledPosts = (db2.scheduledPosts || []).filter((p) => !p.id.startsWith('sch_mh_'));
    db2.scheduledPosts.push(
      {
        id: 'sch_mh_claimed',
        communityId: commId,
        authorId: 'usr_mh_owner',
        title: 'Freshly claimed post',
        message: 'Should be skipped while lease is fresh',
        channels: { inApp: true, discord: false, telegram: false },
        scheduledFor: pastIso,
        status: 'processing',
        processingStartedAt: new Date().toISOString(),
        claimId: 'claim_other_worker',
        attempts: 1,
        maxAttempts: 3,
        createdAt: pastIso
      },
      {
        id: 'sch_mh_partial',
        communityId: commId,
        authorId: 'usr_mh_owner',
        title: 'Partial delivery post',
        message: 'inApp succeeds, telegram errors without token',
        channels: { inApp: true, discord: false, telegram: true },
        scheduledFor: pastIso,
        status: 'scheduled',
        attempts: 0,
        maxAttempts: 3,
        createdAt: pastIso
      },
      {
        id: 'sch_mh_retry',
        communityId: commId,
        authorId: 'usr_mh_owner',
        title: 'All-fail retry post',
        message: 'telegram fails on attempt 1',
        channels: { inApp: false, discord: false, telegram: true },
        scheduledFor: pastIso,
        status: 'scheduled',
        attempts: 0,
        maxAttempts: 3,
        createdAt: pastIso
      },
      {
        id: 'sch_mh_exhausted',
        communityId: commId,
        authorId: 'usr_mh_owner',
        title: 'Exhausted post',
        message: 'telegram fails on final attempt 3',
        channels: { inApp: false, discord: false, telegram: true },
        scheduledFor: pastIso,
        status: 'scheduled',
        attempts: 2,
        maxAttempts: 3,
        createdAt: pastIso
      },
      {
        id: 'sch_mh_tg_scoped',
        communityId: commId,
        scopeKey: 'telegram:-10077665544',
        authorId: 'usr_mh_owner',
        title: 'TG-scoped post',
        message: 'Must not attempt Discord channel when scoped to Telegram',
        channels: { inApp: true, discord: true, telegram: false },
        scheduledFor: pastIso,
        status: 'scheduled',
        attempts: 0,
        maxAttempts: 3,
        createdAt: pastIso
      }
    );
    // Add matching telegram-scoped Pro sub so sch_mh_tg_scoped passes Pro entitlement gate
    db2.subscriptions.push({
      id: 'sub_mh_tg_pro',
      communityId: commId,
      scopeKey: 'telegram:-10077665544',
      ownerId: 'usr_mh_owner',
      tier: 'pro',
      status: 'active',
      billingProvider: 'whop',
      currentPeriodEnd: new Date(Date.now() + 30 * 86400_000).toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso
    });
    saveDatabase(db2);

    // Mock fetch to fail any TG/DC webhook calls deterministically
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, description: 'mock error' }), { status: 500 });

    const procRes = await dbOperations.processDueScheduledPosts(
      { NODE_ENV: 'test', TELEGRAM_BOT_TOKEN: 'mock_tg_token', DISCORD_BOT_TOKEN: 'mock_dc_token' },
      commId
    );
    const afterDb = getDatabase();
    const byId = new Map((afterDb.scheduledPosts || []).map((p) => [p.id, p]));

    assert.equal(byId.get('sch_mh_claimed')?.claimId, 'claim_other_worker', 'Fresh lease must not be stolen');
    assert.equal(byId.get('sch_mh_claimed')?.status, 'processing', 'Fresh lease must stay processing');
    assert.equal(byId.get('sch_mh_partial')?.status, 'partially_published', 'inApp sent + telegram error must be partially_published');
    assert.equal(byId.get('sch_mh_retry')?.status, 'retry_scheduled', 'All failed with attempts left must be retry_scheduled');
    assert.ok(byId.get('sch_mh_retry')?.nextRetryAt, 'retry_scheduled must set nextRetryAt');
    assert.equal(byId.get('sch_mh_exhausted')?.status, 'failed', 'All failed at maxAttempts must be failed');
    assert.equal(byId.get('sch_mh_tg_scoped')?.status, 'published', 'telegram-scoped post must skip Discord and publish inApp cleanly');
    assert.equal(byId.get('sch_mh_tg_scoped')?.deliveryStatus?.discord, 'skipped_not_configured', 'telegram-scoped post must mark Discord skipped_not_configured');
    assert.equal(procRes.processed, 4, `Expected 4 processed posts (claimed skipped), got ${procRes.processed}`);
    pass('processDueScheduledPosts enforces atomic lease claim, scopeKey channel isolation, partially_published, retry_scheduled, and failed');

    // 11. Health check liveness vs readiness probes
    const liveRes = await healthGet(new NextRequest('https://example.com/api/health?probe=live'));
    const liveJson = await liveRes.json();
    assert.equal(liveRes.status, 200);
    assert.equal(liveJson.status, 'alive');
    assert.equal(liveJson.probe, 'liveness');

    const readyProdRes = await healthGet(
      new NextRequest('https://example.com/api/health?probe=ready'),
      { env: { NODE_ENV: 'production', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '' } }
    );
    const readyProdJson = await readyProdRes.json();
    assert.equal(readyProdRes.status, 503, 'Readiness in production must return 503 when Supabase is unconfigured');
    assert.equal(readyProdJson.status, 'degraded');
    assert.equal(readyProdJson.probe, 'readiness');
    pass('Health endpoint separates liveness (200) and production readiness (503 when DB unconfigured)');

    // 12. Refund policy & .env.example completeness
    const policiesSrc = fs.readFileSync('components/PrivacyPoliciesSection.tsx', 'utf8');
    assert.match(policiesSrc, /Refund & Dispute Policy/, 'PrivacyPoliciesSection must include Refund Policy (EN)');
    assert.match(policiesSrc, /سياسة الاسترداد والنزاعات/, 'PrivacyPoliciesSection must include Refund Policy (AR)');
    const envExample = fs.readFileSync('.env.example', 'utf8');
    for (const k of ['WEBHOOK_ENCRYPTION_KEY', 'SUPABASE_STORAGE_BUCKET', 'WHOP_ALLOW_DIRECT_CHECKOUT', 'NEXT_PUBLIC_APP_URL']) {
      assert.match(envExample, new RegExp(k), `.env.example must document ${k}`);
    }
    pass('Legal Refund Policy (EN/AR) and .env.example documentation verified');

    console.log(`\nALL ${passed}/${passed} MASTER HARDENING CHECKS PASSED!`);
  } finally {
    globalThis.fetch = originalFetch;
    if (backup !== null) {
      fs.writeFileSync(DB_PATH, backup);
    } else if (fs.existsSync(DB_PATH)) {
      fs.unlinkSync(DB_PATH);
    }
  }
}

run().catch((err) => {
  console.error('MASTER HARDENING TEST FAILED:', err);
  process.exit(1);
});
