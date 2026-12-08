// Community OS — Workspace Billing, MAM Ledger, Plan Enforcement & Auth Consistency E2E Suite
// Verifies Free/Pro workspace caps, MAM dedup (linked TG+DC), 80% warnings, 100% member-safe block,
// owner exemption, data-retention/leave/delete safety, Whop Standard Webhooks security & idempotency,
// paid-through cancel, downgrade pausing & connection switching, unified/separate mode, and TG Widget HMAC auth.
//
// Usage:
//   node scripts/verify_billing_and_workspace_e2e.mjs --self-host [--skip-build]

import crypto from 'crypto';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const SELF_HOST = process.argv.includes('--self-host') || !process.env.TEST_BASE_URL;
const SKIP_BUILD = process.argv.includes('--skip-build');
const APP_PORT = 3096;
const MOCK_TELEGRAM_PORT = 4112;
const DB_PATH = path.resolve(process.cwd(), 'data/community_os_db.json');

let passed = 0;
let failed = 0;
const failures = [];

function check(cond, label, details = '') {
  if (cond) {
    passed++;
    console.log(`[PASS] ${label}`);
  } else {
    failed++;
    failures.push({ label, details });
    console.error(`[FAIL] ${label}${details ? ` — ${details}` : ''}`);
  }
}

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function mergeCookies(existing, setCookieHeaders) {
  const jar = new Map();
  if (existing) {
    for (const part of existing.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : setCookieHeaders ? [setCookieHeaders] : [];
  for (const h of arr) {
    const kv = h.split(';')[0];
    const idx = kv.indexOf('=');
    if (idx > 0) {
      const k = kv.slice(0, idx).trim();
      const v = kv.slice(idx + 1).trim();
      if (v === '' || /Max-Age=0/i.test(h)) jar.delete(k);
      else jar.set(k, v);
    }
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function httpJson(baseUrl, urlPath, method = 'GET', body = null, cookie = '', extraHeaders = {}) {
  const isWebhook =
    urlPath.startsWith('/api/telegram/webhook') ||
    urlPath.startsWith('/api/discord/interactions') ||
    urlPath.startsWith('/api/webhooks/');
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(!isWebhook ? { Origin: new URL(baseUrl).origin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { res, data, cookie: mergeCookies(cookie, getSetCookies(res)) };
}

function signDiscordPayload(rawBody, privateKey) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = crypto.sign(null, Buffer.from(timestamp + rawBody, 'utf8'), privateKey).toString('hex');
  return { timestamp, signature };
}

async function sendDiscordInteraction(baseUrl, payload, privateKey) {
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
  const data = await res.json().catch(() => null);
  return { res, data };
}

function signWhopHeaders(secret, eventId, rawBody, timestampSec = Math.floor(Date.now() / 1000)) {
  const key = Buffer.from(secret.replace(/^(whsec_|ws_)/, ''), 'base64');
  const sig = crypto
    .createHmac('sha256', key)
    .update(`${eventId}.${timestampSec}.${rawBody}`, 'utf8')
    .digest('base64');
  return {
    'Content-Type': 'application/json',
    'webhook-id': eventId,
    'webhook-timestamp': String(timestampSec),
    'webhook-signature': `v1,${sig}`
  };
}

function startMockTelegramServer() {
  const sentMessages = [];
  const rsaPair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const rsaJwk = {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid: 'mock-billing-rsa-1',
    ...crypto.createPublicKey(rsaPair.publicKey).export({ format: 'jwk' })
  };

  function signIdToken(payload) {
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: rsaJwk.kid })).toString('base64url');
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signer = crypto.createSign('SHA256');
    signer.update(`${headerB64}.${payloadB64}`);
    const sigB64 = signer.sign(rsaPair.privateKey, 'base64url');
    return `${headerB64}.${payloadB64}.${sigB64}`;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`);
    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;

    if (req.method === 'GET' && url.pathname === '/.well-known/jwks.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [rsaJwk] }));
      return;
    }

    if (url.pathname.includes('/getChatMember')) {
      const body = rawBody ? JSON.parse(rawBody) : {};
      const userId = String(url.searchParams.get('user_id') || body.user_id || '0');
      const status = userId.endsWith('999') ? 'left' : 'administrator';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { status, user: { id: Number(userId) || 0 } } }));
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/bot')) {
      try {
        sentMessages.push(JSON.parse(rawBody || '{}'));
      } catch {
        // ignore
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: 7000 + sentMessages.length } }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false }));
  });

  return {
    sentMessages,
    signIdToken,
    start: () => new Promise((r) => server.listen(MOCK_TELEGRAM_PORT, '127.0.0.1', r)),
    stop: async () => {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  };
}

async function loginWithTelegramOidc(baseUrl, mockTg, fields, existingCookie = '') {
  const cfg = await httpJson(baseUrl, '/api/auth/telegram/config', 'GET', null, existingCookie);
  const nonce = cfg.data?.nonce || '';
  const clientId = String(cfg.data?.clientId || '9018720052');
  const nowSec = Math.floor(Date.now() / 1000);
  const idToken = mockTg.signIdToken({
    iss: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
    sub: String(fields.id),
    id: Number(fields.id),
    aud: clientId,
    iat: nowSec,
    exp: nowSec + 3600,
    nonce,
    name: fields.first_name || 'Member',
    preferred_username: fields.username || `tg_${fields.id}`,
    username: fields.username || `tg_${fields.id}`
  });
  const loginRes = await httpJson(
    baseUrl,
    '/api/auth/telegram/login',
    'POST',
    { id_token: idToken },
    cfg.cookie
  );
  return { ...loginRes, idToken, nonceCookie: cfg.cookie };
}

async function waitForServer(url, timeoutMs = 40000) {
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
  const mockTg = startMockTelegramServer();
  await mockTg.start();

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const dcPubHex = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('hex');
  const tgBotToken = '9018720052:mock_billing_e2e_bot_token';
  const tgSecret = `ephemeral_tg_sec_${crypto.randomBytes(8).toString('hex')}`;
  const whopSecret = `whsec_${crypto.randomBytes(24).toString('base64')}`;

  let child = null;
  const baseUrl = SELF_HOST ? `http://127.0.0.1:${APP_PORT}` : process.env.TEST_BASE_URL;

  try {
    if (SELF_HOST) {
      const testEnv = {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: '.next-test',
        APP_URL: baseUrl,
        NEXT_PUBLIC_APP_URL: baseUrl,
        TELEGRAM_API_BASE_URL: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
        TELEGRAM_OIDC_BASE_URL: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
        TELEGRAM_OIDC_CLIENT_ID: '9018720052',
        TELEGRAM_OIDC_CLIENT_SECRET: 'mock_billing_tg_oidc_secret',
        TELEGRAM_BOT_TOKEN: tgBotToken,
        TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot',
        TELEGRAM_WEBHOOK_SECRET: tgSecret,
        DISCORD_PUBLIC_KEY: dcPubHex,
        WHOP_WEBHOOK_SECRET: whopSecret,
        WHOP_PRO_PLAN_ID: 'plan_EnLTk9EEABS5m',
        SUPABASE_URL: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        SUPABASE_SECRET_KEY: ''
      };

      if (!SKIP_BUILD) {
        console.log('[INFO] Building isolated .next-test bundle...');
        await new Promise((resolve, reject) => {
          const b = spawn('./node_modules/.bin/next', ['build'], { env: testEnv, stdio: 'pipe' });
          let out = '';
          b.stdout?.on('data', (d) => { out += d.toString(); });
          b.stderr?.on('data', (d) => { out += d.toString(); });
          b.on('close', (c) => (c === 0 ? resolve(true) : reject(new Error(out.slice(-1500)))));
        });
      }

      let logs = '';
      child = spawn('./node_modules/.bin/next', ['start', '-p', String(APP_PORT)], {
        env: testEnv,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      child.stdout?.on('data', (d) => { logs += d.toString(); });
      child.stderr?.on('data', (d) => { logs += d.toString(); });
      const ready = await waitForServer(baseUrl, 45000);
      if (!ready) throw new Error(`Server failed to bind:\n${logs.slice(-1500)}`);
    }

    console.log('\n===================================================================');
    console.log('COMMUNITY OS — WORKSPACE BILLING, MAM & ENFORCEMENT E2E SUITE');
    console.log('===================================================================\n');

    const ts = Date.now();

    // -------------------------------------------------------------------
    // 1. TELEGRAM OIDC AUTH (telegram-login.js JWKS + Nonce + PKCE)
    // -------------------------------------------------------------------
    const tgCfg = await httpJson(baseUrl, '/api/auth/telegram/config');
    check(
      tgCfg.res.status === 200 &&
        tgCfg.data?.authMode === 'telegram_oidc' &&
        tgCfg.data?.sdkUrl === 'https://telegram.org/js/telegram-login.js' &&
        Boolean(tgCfg.data?.nonce) &&
        getSetCookies(tgCfg.res).some((h) => h.startsWith('cos_tg_login_nonce=')),
      'Auth 1: /api/auth/telegram/config returns OIDC config and signed HttpOnly nonce cookie'
    );

    const legacyWidgetReject = await httpJson(baseUrl, '/api/auth/telegram/login', 'POST', {
      id: 5510001,
      auth_date: Math.floor(Date.now() / 1000),
      hash: 'a'.repeat(64)
    });
    check(legacyWidgetReject.res.status === 410, 'Auth 2: POST /api/auth/telegram/login retires deprecated widget HMAC with 410 Gone');

    const authRedirect = await fetch(`${baseUrl}/api/auth/telegram/authorize`, { redirect: 'manual' });
    const authLoc = authRedirect.headers.get('location') || '';
    check(
      authRedirect.status >= 300 &&
        authRedirect.status < 400 &&
        authLoc.includes('client_id=') &&
        authLoc.includes('code_challenge_method=S256') &&
        !authLoc.includes('bot_id='),
      'Auth 3: /api/auth/telegram/authorize redirects with OIDC PKCE S256 (client_id, zero deprecated bot_id)'
    );

    const oidcLoginRes = await loginWithTelegramOidc(baseUrl, mockTg, {
      id: 5510001,
      first_name: 'Owner',
      username: 'ws_owner_tg'
    });
    const replayRes = await httpJson(
      baseUrl,
      '/api/auth/telegram/login',
      'POST',
      { id_token: oidcLoginRes.idToken },
      oidcLoginRes.cookie
    );
    check(
      oidcLoginRes.res.status === 200 &&
        oidcLoginRes.data?.authMethod === 'telegram_oidc_id_token' &&
        replayRes.res.status === 401,
      'Auth 4: Telegram OIDC id_token login succeeds and consumes single-use nonce (replay returns 401)'
    );

    // -------------------------------------------------------------------
    // 2. OWNER WORKSPACE & FREE PLAN ENFORCEMENT
    // -------------------------------------------------------------------
    const ownerSignup = await httpJson(baseUrl, '/api/auth/signup', 'POST', {
      email: `ws_owner_${ts}@example.com`,
      password: 'OwnerPassword123!',
      name: 'Workspace Owner'
    });
    const ownerCookie = ownerSignup.cookie;
    const ownerId = ownerSignup.data?.user?.id;
    check(ownerSignup.res.status === 201 && Boolean(ownerId), 'Setup: Created fresh workspace owner');

    const otherOwnerSignup = await httpJson(baseUrl, '/api/auth/signup', 'POST', {
      email: `other_owner_${ts}@example.com`,
      password: 'OtherPassword123!',
      name: 'Other Owner'
    });
    const otherCookie = otherOwnerSignup.cookie;
    const otherCommRes = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'create_community', payload: { name: 'Other Private Guild', description: 'Isolation target' } },
      otherCookie
    );
    const otherCommId = otherCommRes.data?.result?.id;

    // Create 1st community (Allowed on Free)
    const comm1Res = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'create_community', payload: { name: 'Alpha Workspace Guild', description: 'Primary Free community' } },
      ownerCookie
    );
    const comm1Id = comm1Res.data?.result?.id;
    check(comm1Res.res.status === 200 && Boolean(comm1Id), 'Free Cap 1: Owner created 1st community on Free plan');

    // Attempt 2nd community on Free -> 403
    const comm2Blocked = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'create_community', payload: { name: 'Blocked Second Guild', description: 'Should fail on Free' } },
      ownerCookie
    );
    check(comm2Blocked.res.status === 403, 'Free Cap 2: 2nd community blocked on Free plan (403)');

    // Connect 1st TG group via /api/telegram/challenge + /connect webhook
    const ch1 = await httpJson(baseUrl, '/api/telegram/challenge', 'POST', { communityId: comm1Id }, ownerCookie);
    check(ch1.res.status === 200 && Boolean(ch1.data?.challenge?.code), 'Free Cap 3: Issued 1st TG challenge');

    const ownerTgId = 8801001;
    // Link owner's TG identity so /connect confirms ownership
    const ownerCookieLinked = (
      await loginWithTelegramOidc(
        baseUrl,
        mockTg,
        { id: ownerTgId, first_name: 'Workspace', username: 'ws_owner' },
        ownerCookie
      )
    ).cookie;

    const tgHeaders = { 'x-telegram-bot-api-secret-token': tgSecret };
    const TG_GROUP_1 = '-100771001';
    const connect1Res = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700101,
        message: {
          message_id: 1,
          chat: { id: Number(TG_GROUP_1), type: 'supergroup', title: 'Alpha TG Group 1' },
          from: { id: ownerTgId, username: 'ws_owner', first_name: 'Workspace' },
          text: `/connect ${ch1.data.challenge.code}`
        }
      },
      '',
      tgHeaders
    );
    check(
      connect1Res.res.status === 200 && /Linked|Connected/i.test(connect1Res.data?.replyText || ''),
      'Free Cap 4: Connected 1st Telegram group via /connect'
    );

    // 2nd TG group challenge on Free -> 403
    const ch2Blocked = await httpJson(baseUrl, '/api/telegram/challenge', 'POST', { communityId: comm1Id }, ownerCookieLinked);
    check(ch2Blocked.res.status === 403, 'Free Cap 5: 2nd Telegram group blocked on Free workspace (403)');

    // Connect 1st Discord server -> 200, 2nd Discord server -> 403
    const DC_GUILD_1 = '991100110011001';
    const dc1Res = await httpJson(
      baseUrl,
      '/api/discord/connect',
      'POST',
      { communityId: comm1Id, serverId: DC_GUILD_1, serverName: 'Alpha Discord 1', channelId: '111222333' },
      ownerCookieLinked
    );
    const dc2Blocked = await httpJson(
      baseUrl,
      '/api/discord/connect',
      'POST',
      { communityId: comm1Id, serverId: '991100110011002', serverName: 'Blocked Discord 2', channelId: '111222444' },
      ownerCookieLinked
    );
    check(dc1Res.res.status === 200 && dc2Blocked.res.status === 403, 'Free Cap 6: 1st Discord server allowed, 2nd blocked (403)');

    // -------------------------------------------------------------------
    // 3. MAM LEDGER, OWNER EXEMPT, DEDUP (TG+DC = 1 MAM), 80% WARNING, 100% CAP
    // -------------------------------------------------------------------
    // Owner performing actions NEVER increments MAM
    await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'create_request', payload: { communityId: comm1Id, title: 'Owner Setup Signal', description: 'Should keep MAM at 0' } },
      ownerCookieLinked
    );
    const subInit = await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    check(
      subInit.data?.workspaceSummary?.mamUsed === 0 &&
        subInit.data?.workspaceSummary?.mamLimit === 100 &&
        subInit.data?.pricing?.priceSource === 'fallback_unverified',
      'MAM 1 & Pricing: Owner activity keeps MAM=0 and missing Whop API key labels pricing fallback_unverified'
    );

    // Checkout redirect notice NEVER activates Pro before paid webhook
    const subCheckoutSpoof = await httpJson(
      baseUrl,
      `/api/billing/subscription?communityId=${comm1Id}&checkout=success`,
      'GET',
      null,
      ownerCookieLinked
    );
    check(
      subCheckoutSpoof.data?.workspaceSummary?.effectiveTier === 'free',
      'Billing Security: Returning from checkout query param NEVER activates Pro without verified webhook'
    );

    // Linked TG+DC member case A: link both TG & DC first -> participate on Discord & Web -> 1 MAM!
    const dualMemberA = await httpJson(baseUrl, '/api/auth/signup', 'POST', {
      email: `dual_a_${ts}@example.com`,
      password: 'MemberPassword123!',
      name: 'Dual Linked Member A'
    });
    const dualMemberAId = dualMemberA.data?.user?.id;
    let dualACookie = (
      await loginWithTelegramOidc(
        baseUrl,
        mockTg,
        { id: 7700001, first_name: 'DualA', username: 'dual_a_tg' },
        dualMemberA.cookie
      )
    ).cookie;
    await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'link_platform_identity', payload: { platform: 'discord', externalId: '777000100000000001', externalUsername: 'dual_a_dc' } },
      dualACookie
    );
    await httpJson(baseUrl, '/api/data', 'POST', { action: 'join_community', payload: { communityId: comm1Id } }, dualACookie);

    // Discord bot interaction from DualA
    const dcDualRes = await sendDiscordInteraction(
      baseUrl,
      {
        type: 2,
        guild_id: DC_GUILD_1,
        channel_id: '111222333',
        member: { user: { id: '777000100000000001', username: 'dual_a_dc', global_name: 'Dual A' } },
        data: { name: 'hub' }
      },
      privateKey
    );
    // Telegram bot interaction from DualA
    const tgDualRes = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700102,
        message: {
          message_id: 2,
          chat: { id: Number(TG_GROUP_1), type: 'supergroup', title: 'Alpha TG Group 1' },
          from: { id: 7700001, username: 'dual_a_tg', first_name: 'DualA' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const subAfterDualA = await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    check(
      dcDualRes.res.status === 200 &&
        tgDualRes.res.status === 200 &&
        subAfterDualA.data?.workspaceSummary?.mamUsed === 1,
      'MAM 2 (Anti-Double-Count): Same user linked TG + DC interacting on both bots + Web counts as 1 MAM',
      `mamUsed=${subAfterDualA.data?.workspaceSummary?.mamUsed}`
    );

    // Identity-merge dedup case B: unlinked TG user participates via /help_request -> later links to Web account with Discord -> still counts ONCE!
    const tgMergeId = 7700002;
    const preMergeUserSignup = await httpJson(baseUrl, '/api/auth/signup', 'POST', {
      email: `merge_b_${ts}@example.com`,
      password: 'MemberPassword123!',
      name: 'Merge User B'
    });
    // Temporarily send Discord interaction first as unlinked, no — first link TG via link_platform_identity? No, participate via Web / join_community FIRST?
    // Wait: let's inject a Telegram-only user who participates on TG first (without linking), OR log in via TG Widget -> participate -> then link Discord on same account!
    const tgOnlyLogin = await loginWithTelegramOidc(
      baseUrl,
      mockTg,
      { id: tgMergeId, first_name: 'MergeTG', username: 'merge_tg' }
    );
    await httpJson(baseUrl, '/api/data', 'POST', { action: 'join_community', payload: { communityId: comm1Id } }, tgOnlyLogin.cookie);
    // Participate on Telegram (/hub)
    await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700103,
        message: {
          message_id: 3,
          chat: { id: Number(TG_GROUP_1), type: 'supergroup', title: 'Alpha TG Group 1' },
          from: { id: tgMergeId, username: 'merge_tg', first_name: 'MergeTG' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const subAfterMerge1 = await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    // Now link Discord to this SAME TG user and send Discord /hub
    await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'link_platform_identity', payload: { platform: 'discord', externalId: '777000200000000002', externalUsername: 'merge_dc' } },
      tgOnlyLogin.cookie
    );
    await sendDiscordInteraction(
      baseUrl,
      {
        type: 2,
        guild_id: DC_GUILD_1,
        channel_id: '111222333',
        member: { user: { id: '777000200000000002', username: 'merge_dc' } },
        data: { name: 'hub' }
      },
      privateKey
    );
    const subAfterMerge2 = await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    check(
      subAfterMerge1.data?.workspaceSummary?.mamUsed === 2 &&
        subAfterMerge2.data?.workspaceSummary?.mamUsed === 2,
      'MAM 3: Linking Discord later to active Telegram user merges without double-counting (MAM stays 2)',
      `before=${subAfterMerge1.data?.workspaceSummary?.mamUsed} after=${subAfterMerge2.data?.workspaceSummary?.mamUsed}`
    );

    // Fill MAM from 2 -> 80 to trigger 80% warning once, then -> 100
    // (For speed and deterministic E2E testing, create members sequentially in batches of 10 via signup + join_community)
    const createActiveMember = async (idx) => {
      const mSign = await httpJson(baseUrl, '/api/auth/signup', 'POST', {
        email: `mam_m_${idx}_${ts}@example.com`,
        password: 'MemberPassword123!',
        name: `MAM Member ${idx}`
      });
      const j = await httpJson(baseUrl, '/api/data', 'POST', { action: 'join_community', payload: { communityId: comm1Id } }, mSign.cookie);
      return { cookie: mSign.cookie, userId: mSign.data?.user?.id, status: j.res.status, data: j.data };
    };

    for (let batchStart = 3; batchStart <= 79; batchStart += 10) {
      const end = Math.min(79, batchStart + 9);
      const promises = [];
      for (let i = batchStart; i <= end; i++) promises.push(createActiveMember(i));
      await Promise.all(promises);
    }

    const member80 = await createActiveMember(80);
    const ownerDataAt80 = await httpJson(baseUrl, `/api/data?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    const warn80CountBefore = (ownerDataAt80.data?.data?.notifications || []).filter((n) => n.id.startsWith('ntf_mam_80_')).length;
    await createActiveMember(81);
    const ownerDataAt81 = await httpJson(baseUrl, `/api/data?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    const warn80CountAfter = (ownerDataAt81.data?.data?.notifications || []).filter((n) => n.id.startsWith('ntf_mam_80_')).length;
    check(
      member80.status === 200 && warn80CountBefore === 1 && warn80CountAfter === 1,
      'MAM 4: 80% capacity warning fires once per billing month (at 80/100) without spamming on 81st member',
      `before=${warn80CountBefore} after=${warn80CountAfter}`
    );

    for (let batchStart = 82; batchStart <= 100; batchStart += 10) {
      const end = Math.min(100, batchStart + 9);
      const promises = [];
      for (let i = batchStart; i <= end; i++) promises.push(createActiveMember(i));
      await Promise.all(promises);
    }

    const subAt100 = await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    check(
      subAt100.data?.workspaceSummary?.mamUsed === 100 && subAt100.data?.workspaceSummary?.mamPct === 100,
      'MAM 5: Reached exact 100/100 Free MAM capacity',
      `mamUsed=${subAt100.data?.workspaceSummary?.mamUsed}`
    );

    // 101st uncounted member rejected cleanly across Web API, Telegram Bot, and Discord Bot WITHOUT exposing billing details!
    const member101 = await createActiveMember(101);
    const m101Msg = String(member101.data?.error || '');
    check(
      member101.status === 403 &&
        /monthly capacity/i.test(m101Msg) &&
        !/whop|upgrade|pro|\$15/i.test(m101Msg),
      'MAM 6 (Web 100% Block): 101st member blocked (403) with neutral non-payment capacity message',
      `status=${member101.status} msg=${m101Msg}`
    );

    // Telegram uncounted 101st member -> capacity message without billing pitch
    const tg101Login = await loginWithTelegramOidc(
      baseUrl,
      mockTg,
      { id: 7700101, first_name: 'Member101', username: 'tg_m101' }
    );
    const tg101Hub = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700104,
        message: {
          message_id: 4,
          chat: { id: Number(TG_GROUP_1), type: 'supergroup', title: 'Alpha TG Group 1' },
          from: { id: 7700101, username: 'tg_m101', first_name: 'Member101' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const tg101Reply = String(tg101Hub.data?.replyText || '');
    check(
      tg101Hub.res.status === 200 &&
        /capacity|admin/i.test(tg101Reply) &&
        !/whop|upgrade|pro|\$15/i.test(tg101Reply),
      'MAM 7 (Telegram Bot 100% Block): Uncounted member receives non-payment capacity notice (zero pricing)',
      `reply=${tg101Reply}`
    );

    // Discord uncounted 101st member -> capacity message without billing pitch
    const dc101Signup = await httpJson(baseUrl, '/api/auth/signup', 'POST', {
      email: `dc_m101_${ts}@example.com`,
      password: 'MemberPassword123!',
      name: 'Discord Member 101'
    });
    await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'link_platform_identity', payload: { platform: 'discord', externalId: '777010100000000101', externalUsername: 'dc_m101' } },
      dc101Signup.cookie
    );
    const dc101Hub = await sendDiscordInteraction(
      baseUrl,
      {
        type: 2,
        guild_id: DC_GUILD_1,
        channel_id: '111222333',
        member: { user: { id: '777010100000000101', username: 'dc_m101' } },
        data: { name: 'hub' }
      },
      privateKey
    );
    const dc101Content = String(dc101Hub.data?.data?.content || '');
    check(
      dc101Hub.res.status === 200 &&
        /capacity|admin/i.test(dc101Content) &&
        !/whop|upgrade|pro|\$15/i.test(dc101Content),
      'MAM 8 (Discord Bot 100% Block): Uncounted member receives ephemeral non-payment capacity notice (zero pricing)',
      `content=${dc101Content}`
    );

    // Already-counted member (DualA) STILL succeeds on Web, TG, DC, plus export_my_data & leave_community!
    const dualAReq = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'create_request', payload: { communityId: comm1Id, title: 'Counted Member Request', description: 'Must stay open at 100%' } },
      dualACookie
    );
    const dualATgHub = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700105,
        message: {
          message_id: 5,
          chat: { id: Number(TG_GROUP_1), type: 'supergroup', title: 'Alpha TG Group 1' },
          from: { id: 7700001, username: 'dual_a_tg', first_name: 'DualA' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const m80Export = await httpJson(baseUrl, '/api/data', 'POST', { action: 'export_my_data', payload: {} }, member80.cookie);
    const m80Leave = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'leave_community', payload: { communityId: comm1Id } },
      member80.cookie
    );
    // Unlinking platform must NEVER decrement MAM
    await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'unlink_platform_identity', payload: { platform: 'discord' } },
      dualACookie
    );
    const subAfterLeaveUnlink = await httpJson(
      baseUrl,
      `/api/billing/subscription?communityId=${comm1Id}`,
      'GET',
      null,
      ownerCookieLinked
    );
    check(
      dualAReq.res.status === 200 &&
        dualATgHub.res.status === 200 &&
        !/capacity/i.test(dualATgHub.data?.replyText || '') &&
        m80Export.res.status === 200 &&
        m80Leave.res.status === 200 &&
        subAfterLeaveUnlink.data?.workspaceSummary?.mamUsed === 100,
      'MAM 9 (Always-Open & Non-Decrement): Counted member active, export/leave work at 100%, MAM never decrements'
    );

    // -------------------------------------------------------------------
    // 4. WHOP WEBHOOK SECURITY, IDEMPOTENCY, PRO ACTIVATION & WORKSPACE
    // -------------------------------------------------------------------
    const badHmacRes = await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': `evt_bad_${ts}`,
        'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
        'webhook-signature': 'v1,ZmFrZVNpZ25hdHVyZQ=='
      },
      body: JSON.stringify({ action: 'membership.went_valid', data: { plan_id: 'plan_EnLTk9EEABS5m', custom_metadata: { community_id: comm1Id } } })
    });
    const wrongPlanRaw = JSON.stringify({
      action: 'membership.went_valid',
      id: `evt_wplan_${ts}`,
      data: { id: `sub_w_${ts}`, plan_id: 'plan_WRONG', custom_metadata: { community_id: comm1Id } }
    });
    const wrongPlanRes = await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: signWhopHeaders(whopSecret, `evt_wplan_${ts}`, wrongPlanRaw),
      body: wrongPlanRaw
    });
    check(
      badHmacRes.status === 401 && wrongPlanRes.status === 422,
      'Whop Security: Forged HMAC rejected (401) and wrong plan_id rejected (422)'
    );

    // Create tracked PendingCheckout -> correlate via checkout_id
    const checkoutStart = await httpJson(
      baseUrl,
      '/api/billing/subscription',
      'POST',
      { action: 'create_checkout', communityId: comm1Id },
      ownerCookieLinked
    );
    const checkoutId = checkoutStart.data?.checkoutId;
    check(checkoutStart.res.status === 200 && Boolean(checkoutId), 'Whop Checkout: Created PendingCheckout record');

    const proEvtId = `evt_pro_valid_${ts}`;
    const proSubId = `mem_whop_${ts}`;
    const proBody = JSON.stringify({
      action: 'membership.went_valid',
      id: proEvtId,
      data: {
        id: proSubId,
        plan_id: 'plan_EnLTk9EEABS5m',
        user_id: `whop_u_${ts}`,
        custom_metadata: { checkout_id: checkoutId }
      }
    });
    const proUpgrade1 = await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: signWhopHeaders(whopSecret, proEvtId, proBody),
      body: proBody
    });
    const proUpgradeDup = await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: signWhopHeaders(whopSecret, proEvtId, proBody),
      body: proBody
    });
    const proDupJson = await proUpgradeDup.json();
    const subAfterPro = await httpJson(
      baseUrl,
      `/api/billing/subscription?communityId=${comm1Id}`,
      'GET',
      null,
      ownerCookieLinked
    );
    check(
      proUpgrade1.status === 200 &&
        proUpgradeDup.status === 200 &&
        proDupJson.duplicate === true &&
        subAfterPro.data?.workspaceSummary?.effectiveTier === 'pro' &&
        subAfterPro.data?.workspaceSummary?.mamLimit === 1000 &&
        subAfterPro.data?.workspaceSummary?.telegramGroupsLimit === 5 &&
        subAfterPro.data?.workspaceSummary?.discordServersLimit === 5 &&
        subAfterPro.data?.workspaceSummary?.communitiesLimit === 10,
      'Whop Activation & Idempotency: Duplicate webhook idempotent, workspace upgraded to Pro (1000 MAM, 5 TG, 5 DC, 10 communities)'
    );

    // Previously blocked TG user (tg101Login) can now access /hub & member101 can now join!
    const tg101NowAllowed = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700106,
        message: {
          message_id: 6,
          chat: { id: Number(TG_GROUP_1), type: 'supergroup', title: 'Alpha TG Group 1' },
          from: { id: 7700101, username: 'tg_m101', first_name: 'Member101' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    check(
      tg101NowAllowed.res.status === 200 && !/capacity/i.test(tg101NowAllowed.data?.replyText || ''),
      'Pro Unlocked Bots: Member 101 can now participate in Telegram Bot after Pro upgrade'
    );

    // Unified -> Separate Mode + 2nd Community + 2nd TG group + 2nd DC server + Move Connection + IDOR Guard
    const modeSepRes = await httpJson(
      baseUrl,
      '/api/billing/subscription',
      'POST',
      { action: 'set_community_mode', communityMode: 'separate' },
      ownerCookieLinked
    );
    const comm2ProRes = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'create_community', payload: { name: 'Beta Pro Guild', description: 'Second Pro community' } },
      ownerCookieLinked
    );
    const comm2Id = comm2ProRes.data?.result?.id;

    // Connect 2nd TG group via challenge + /connect
    const ch2 = await httpJson(baseUrl, '/api/telegram/challenge', 'POST', { communityId: comm2Id }, ownerCookieLinked);
    const TG_GROUP_2 = '-100771002';
    const connect2Res = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700107,
        message: {
          message_id: 7,
          chat: { id: Number(TG_GROUP_2), type: 'supergroup', title: 'Beta TG Group 2' },
          from: { id: ownerTgId, username: 'ws_owner', first_name: 'Workspace' },
          text: `/connect ${ch2.data?.challenge?.code}`
        }
      },
      '',
      tgHeaders
    );
    const DC_GUILD_2 = '991100110011002';
    const dc2Res = await httpJson(
      baseUrl,
      '/api/discord/connect',
      'POST',
      { communityId: comm2Id, serverId: DC_GUILD_2, serverName: 'Beta Discord 2', channelId: '111222444' },
      ownerCookieLinked
    );
    check(
      modeSepRes.res.status === 200 &&
        comm2ProRes.res.status === 200 &&
        Boolean(comm2Id) &&
        /Linked|Connected/i.test(connect2Res.data?.replyText || '') &&
        dc2Res.res.status === 200,
      'Pro Workspace: Unified/Separate mode, 2nd community, 2nd TG group, and 2nd Discord server succeeded'
    );

    // Move TG_GROUP_2 from comm2Id -> comm1Id and verify MAM stays unchanged, plus IDOR block moving to otherCommId
    const mamBeforeMove = (
      await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked)
    ).data?.workspaceSummary?.mamUsed;
    const moveOk = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      {
        action: 'move_connection_to_community',
        payload: { platform: 'telegram', externalConnectionId: TG_GROUP_2, targetCommunityId: comm1Id }
      },
      ownerCookieLinked
    );
    const moveIdor = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      {
        action: 'move_connection_to_community',
        payload: { platform: 'telegram', externalConnectionId: TG_GROUP_2, targetCommunityId: otherCommId }
      },
      ownerCookieLinked
    );
    const mamAfterMove = (
      await httpJson(baseUrl, `/api/billing/subscription?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked)
    ).data?.workspaceSummary?.mamUsed;
    check(
      moveOk.res.status === 200 && moveIdor.res.status === 403 && mamBeforeMove === mamAfterMove,
      'Workspace Move & IDOR: Owner can move connection between own communities without affecting MAM; cross-owner target blocked (403)'
    );

    // Move TG_GROUP_2 back to comm2Id so pause testing covers both TG groups cleanly
    await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      {
        action: 'move_connection_to_community',
        payload: { platform: 'telegram', externalConnectionId: TG_GROUP_2, targetCommunityId: comm2Id }
      },
      ownerCookieLinked
    );

    // -------------------------------------------------------------------
    // 5. PAID-THROUGH CANCELLATION, REVOCATION, DATA PRESERVATION & SWITCHER
    // -------------------------------------------------------------------
    const futurePeriodEnd = new Date(Date.now() + 15 * 86400000).toISOString();
    const cancelAtEndId = `evt_cancel_end_${ts}`;
    const cancelAtEndBody = JSON.stringify({
      action: 'membership.canceled',
      id: cancelAtEndId,
      data: {
        id: proSubId,
        plan_id: 'plan_EnLTk9EEABS5m',
        cancel_at_period_end: true,
        current_period_end: futurePeriodEnd,
        custom_metadata: { owner_user_id: ownerId }
      }
    });
    await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: signWhopHeaders(whopSecret, cancelAtEndId, cancelAtEndBody),
      body: cancelAtEndBody
    });
    const subPaidThrough = await httpJson(
      baseUrl,
      `/api/billing/subscription?communityId=${comm1Id}`,
      'GET',
      null,
      ownerCookieLinked
    );
    check(
      subPaidThrough.data?.subscription?.status === 'canceled' &&
        subPaidThrough.data?.subscription?.cancelAtPeriodEnd === true &&
        subPaidThrough.data?.workspaceSummary?.effectiveTier === 'pro',
      'Lifecycle (Paid-Through): Canceled subscription with cancel_at_period_end retains Pro until currentPeriodEnd'
    );

    // Immediate revocation / expiration -> downgrade to Free with ZERO data loss & pause extra TG/DC connections
    const dataBeforeRevoke = await httpJson(baseUrl, `/api/data?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    const membersCountBefore = (dataBeforeRevoke.data?.data?.members || []).length;
    const reqsCountBefore = (dataBeforeRevoke.data?.data?.requests || []).length;

    const revokeEvtId = `evt_revoke_${ts}`;
    const revokeBody = JSON.stringify({
      action: 'membership.went_invalid',
      id: revokeEvtId,
      data: {
        id: proSubId,
        plan_id: 'plan_EnLTk9EEABS5m',
        custom_metadata: { owner_user_id: ownerId }
      }
    });
    await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: signWhopHeaders(whopSecret, revokeEvtId, revokeBody),
      body: revokeBody
    });

    const subAfterRevoke = await httpJson(
      baseUrl,
      `/api/billing/subscription?communityId=${comm1Id}`,
      'GET',
      null,
      ownerCookieLinked
    );
    const dataAfterRevoke = await httpJson(baseUrl, `/api/data?communityId=${comm1Id}`, 'GET', null, ownerCookieLinked);
    const pausedTgIds = subAfterRevoke.data?.workspaceSummary?.pausedTelegramGroupIds || [];
    const pausedDcIds = subAfterRevoke.data?.workspaceSummary?.pausedDiscordServerIds || [];

    check(
      subAfterRevoke.data?.workspaceSummary?.effectiveTier === 'free' &&
        subAfterRevoke.data?.workspaceSummary?.overFreeCap === true &&
        pausedTgIds.length === 1 &&
        pausedDcIds.length === 1 &&
        (dataAfterRevoke.data?.data?.members || []).length === membersCountBefore &&
        (dataAfterRevoke.data?.data?.requests || []).length === reqsCountBefore,
      'Lifecycle (Downgrade & Zero Data Loss): Downgraded to Free, preserved all members/requests, paused extra TG & DC connection',
      `pausedTg=${JSON.stringify(pausedTgIds)} pausedDc=${JSON.stringify(pausedDcIds)}`
    );

    // Paused TG group rejects /hub with paused notice, while /help remains available
    const pausedTgId = pausedTgIds[0];
    const pausedTgHub = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700108,
        message: {
          message_id: 8,
          chat: { id: Number(pausedTgId), type: 'supergroup', title: 'Paused TG Group' },
          from: { id: ownerTgId, username: 'ws_owner', first_name: 'Workspace' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const pausedTgHelp = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700109,
        message: {
          message_id: 9,
          chat: { id: Number(pausedTgId), type: 'supergroup', title: 'Paused TG Group' },
          from: { id: ownerTgId, username: 'ws_owner', first_name: 'Workspace' },
          text: '/help'
        }
      },
      '',
      tgHeaders
    );
    check(
      /paused/i.test(pausedTgHub.data?.replyText || '') &&
        !/paused/i.test(pausedTgHelp.data?.replyText || ''),
      'Paused Guard (Telegram): Paused group rejects /hub cleanly while keeping /help open'
    );

    // Paused Discord guild rejects /hub with paused notice, while /status stays open
    const pausedDcId = pausedDcIds[0];
    const pausedDcHub = await sendDiscordInteraction(
      baseUrl,
      {
        type: 2,
        guild_id: pausedDcId,
        channel_id: '111222444',
        member: { user: { id: '777000100000000001', username: 'dual_a_dc' } },
        data: { name: 'hub' }
      },
      privateKey
    );
    const pausedDcStatus = await sendDiscordInteraction(
      baseUrl,
      {
        type: 2,
        guild_id: pausedDcId,
        channel_id: '111222444',
        member: { user: { id: '777000100000000001', username: 'dual_a_dc' } },
        data: { name: 'status' }
      },
      privateKey
    );
    check(
      /paused/i.test(pausedDcHub.data?.data?.content || '') &&
        !/paused/i.test(pausedDcStatus.data?.data?.content || ''),
      'Paused Guard (Discord): Paused server rejects /hub cleanly while keeping /status open'
    );

    // Owner uses select_active_connections to switch active TG group -> previously paused TG group becomes active!
    const switchRes = await httpJson(
      baseUrl,
      '/api/billing/subscription',
      'POST',
      {
        action: 'select_active_connections',
        activeTelegramGroupIds: [pausedTgId],
        activeDiscordServerIds: [pausedDcId]
      },
      ownerCookieLinked
    );
    const newPausedTgIds = switchRes.data?.workspaceSummary?.pausedTelegramGroupIds || [];
    const switchedGroupHub = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 700110,
        message: {
          message_id: 10,
          chat: { id: Number(pausedTgId), type: 'supergroup', title: 'Now Active TG Group' },
          from: { id: ownerTgId, username: 'ws_owner', first_name: 'Workspace' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    check(
      switchRes.res.status === 200 &&
        !newPausedTgIds.includes(pausedTgId) &&
        !/paused/i.test(switchedGroupHub.data?.replyText || ''),
      'Active Connection Switcher: Switched active Free connections cleanly & unpaused selected group'
    );

    // delete_account always remains open even when MAM is 100% and downgraded to Free
    const deleteOpenRes = await httpJson(
      baseUrl,
      '/api/data',
      'POST',
      { action: 'delete_account', payload: {} },
      member101.cookie
    );
    check(deleteOpenRes.res.status === 200, 'Compliance: delete_account stays open even at 100% Free MAM cap');

    console.log('\n===================================================================');
    console.log(`BILLING & WORKSPACE E2E SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('===================================================================');
    if (failed > 0) {
      console.error('Failures:', JSON.stringify(failures, null, 2));
      process.exitCode = 1;
    }
  } finally {
    if (child) child.kill('SIGTERM');
    await mockTg.stop();
    if (dbBackup !== null) {
      fs.writeFileSync(DB_PATH, dbBackup, 'utf8');
      console.log('[INFO] Restored data/community_os_db.json to pre-test snapshot.');
    }
  }
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
