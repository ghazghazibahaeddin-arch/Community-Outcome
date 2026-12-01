// Community OS — Automated Identity, Multi-Community Discovery & Membership Routing Verification Suite
// Tests E2E Scenarios A-F and Security Vectors 1-10 against a real compiled Next.js server
// with local mock Discord OAuth/API + Telegram OIDC/JWKS/Bot API servers.
//
// Usage:
//   node scripts/verify_identity_membership_routing.mjs --self-host

import crypto from 'crypto';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const SELF_HOST = process.argv.includes('--self-host') || !process.env.TEST_BASE_URL;
const SKIP_BUILD = process.argv.includes('--skip-build');
const APP_PORT = 3098;
const MOCK_DISCORD_PORT = 4101;
const MOCK_TELEGRAM_PORT = 4102;

const DB_PATH = path.resolve(process.cwd(), 'data/community_os_db.json');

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
      if (v === '' || /Max-Age=0/i.test(h)) {
        jar.delete(k);
      } else {
        jar.set(k, v);
      }
    }
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

async function httpJson(baseUrl, urlPath, method = 'GET', body = null, cookie = '', extraHeaders = {}) {
  const isWebhook = urlPath.startsWith('/api/telegram/webhook') || urlPath.startsWith('/api/discord/interactions');
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(!isWebhook ? { Origin: baseUrl } : {}),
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
  const nextCookie = mergeCookies(cookie, getSetCookies(res));
  return { res, data, cookie: nextCookie };
}

async function httpManual(baseUrl, urlPath, cookie = '', extraHeaders = {}) {
  const targetUrl = /^https?:\/\//i.test(urlPath) ? urlPath : `${baseUrl}${urlPath}`;
  const res = await fetch(targetUrl, {
    method: 'GET',
    redirect: 'manual',
    headers: {
      Origin: baseUrl,
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders
    }
  });
  const location = res.headers.get('location') || '';
  const nextCookie = mergeCookies(cookie, getSetCookies(res));
  return { res, location, cookie: nextCookie };
}

function isRedirect(status) {
  return status >= 300 && status < 400;
}

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/telegram/webhook`);
      if (r.ok) return true;
    } catch {
      // poll until bound
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

// ---------------------------------------------------------------------------
// Mock Discord & Telegram Providers (with real PKCE S256 & RS256 JWKS signing)
// ---------------------------------------------------------------------------
function startMockProviders() {
  const dcState = {
    codes: new Map(), // code -> { token, challenge }
    tokens: new Map() // token -> { user, guilds, hasGuildsScope }
  };

  const discordServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${MOCK_DISCORD_PORT}`);
    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;

    if (req.method === 'POST' && url.pathname === '/oauth2/token') {
      const params = new URLSearchParams(rawBody);
      const code = params.get('code') || '';
      const verifier = params.get('code_verifier') || '';
      const entry = dcState.codes.get(code);
      if (!entry) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      if (entry.challenge) {
        const computed = crypto.createHash('sha256').update(verifier).digest('base64url');
        if (computed !== entry.challenge) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_pkce_verifier' }));
          return;
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: entry.token, token_type: 'Bearer', scope: 'identify guilds email' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/users/@me') {
      const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const rec = dcState.tokens.get(auth);
      if (!rec) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: '401: Unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(rec.user));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/users/@me/guilds') {
      const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const rec = dcState.tokens.get(auth);
      if (!rec) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: '401: Unauthorized' }));
        return;
      }
      if (!rec.hasGuildsScope) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Missing guilds scope' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(rec.guilds));
      return;
    }

    // Bot Guild inspection endpoints
    const guildMatch = url.pathname.match(/^\/guilds\/([^/]+)$/);
    if (req.method === 'GET' && guildMatch) {
      const gId = decodeURIComponent(guildMatch[1]);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: gId, name: `Discord Guild ${gId}` }));
      return;
    }
    const botMemberMatch = url.pathname.match(/^\/guilds\/([^/]+)\/members\/([^/]+)$/);
    if (req.method === 'GET' && botMemberMatch) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ user: { id: botMemberMatch[2] }, roles: [] }));
      return;
    }
    if (req.method === 'GET' && url.pathname.endsWith('/channels')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ id: 'chan_general_1', name: 'general', type: 0 }]));
      return;
    }
    if (req.method === 'GET' && url.pathname.endsWith('/roles')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ id: 'role_everyone', permissions: '8' }]));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  // Mock Telegram OIDC + Bot API
  const tgKeypair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const tgJwk = {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid: 'mock-tg-key-1',
    ...crypto.createPublicKey(tgKeypair.publicKey).export({ format: 'jwk' })
  };

  function signTgJwt(payload) {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: tgJwk.kid })).toString('base64url');
    const b = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), tgKeypair.privateKey).toString('base64url');
    return `${h}.${b}.${sig}`;
  }

  const tgState = {
    oidcCodes: new Map(), // code -> { sub, username, name, nonce, challenge }
    chatMembers: new Map(), // `${chatId}:${userId}` -> { status } | { errorCode, description }
    sentMessages: [] // captured outbound /bot.../sendMessage & editMessageText payloads
  };

  const telegramServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`);
    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;

    if (req.method === 'GET' && url.pathname === '/.well-known/jwks.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [tgJwk] }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/token') {
      const params = new URLSearchParams(rawBody);
      const code = params.get('code') || '';
      const verifier = params.get('code_verifier') || '';
      const entry = tgState.oidcCodes.get(code);
      if (!entry) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      if (entry.challenge) {
        const computed = crypto.createHash('sha256').update(verifier).digest('base64url');
        if (computed !== entry.challenge) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_pkce_verifier' }));
          return;
        }
      }
      const now = Math.floor(Date.now() / 1000);
      const idToken = signTgJwt({
        iss: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
        aud: '9018720052',
        sub: String(entry.sub),
        preferred_username: entry.username,
        name: entry.name,
        nonce: entry.nonce,
        iat: now,
        exp: now + 300
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock_tg_access', id_token: idToken, token_type: 'Bearer' }));
      return;
    }

    // Telegram Bot API endpoints (supports both GET query params and POST JSON)
    if (url.pathname.includes('/getChatMember')) {
      const body = rawBody ? JSON.parse(rawBody) : {};
      const chatIdParam = url.searchParams.get('chat_id') || body.chat_id;
      const userIdParam = url.searchParams.get('user_id') || body.user_id;
      const key = `${String(chatIdParam)}:${String(userIdParam)}`;
      const entry = tgState.chatMembers.get(key);
      if (!entry) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, result: { status: 'left', user: { id: Number(userIdParam) || 0 } } }));
        return;
      }
      if (entry.errorCode) {
        res.writeHead(entry.errorCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error_code: entry.errorCode, description: entry.description }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { status: entry.status, user: { id: Number(userIdParam) || 0 } } }));
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/bot')) {
      try {
        const parsed = rawBody ? JSON.parse(rawBody) : {};
        tgState.sentMessages.push(parsed);
      } catch {
        // ignore non-json
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: 9000 + tgState.sentMessages.length } }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, description: 'Not found' }));
  });

  return {
    dcState,
    tgState,
    start: async () => {
      await Promise.all([
        new Promise((r) => discordServer.listen(MOCK_DISCORD_PORT, '127.0.0.1', r)),
        new Promise((r) => telegramServer.listen(MOCK_TELEGRAM_PORT, '127.0.0.1', r))
      ]);
    },
    stop: async () => {
      discordServer.closeAllConnections?.();
      telegramServer.closeAllConnections?.();
      await Promise.all([
        new Promise((r) => discordServer.close(r)),
        new Promise((r) => telegramServer.close(r))
      ]);
    }
  };
}

// Helper: execute full Discord User OAuth flow against mock Discord provider
async function runDiscordUserLogin(baseUrl, mock, opts) {
  let cookie = opts.initialCookie || '';
  const returnToParam = opts.returnTo ? `&returnTo=${encodeURIComponent(opts.returnTo)}` : '';
  const startRes = await httpJson(
    baseUrl,
    `/api/discord/connect?mode=user&redirect=false${returnToParam}`,
    'GET',
    null,
    cookie
  );
  cookie = startRes.cookie;
  const authUrlStr = startRes.data?.installUrl || startRes.data?.authUrl;
  if (!authUrlStr) {
    throw new Error(`Discord connect missing installUrl: ${JSON.stringify(startRes.data)}`);
  }
  const authUrl = new URL(authUrlStr);
  const state = authUrl.searchParams.get('state');
  const challenge = authUrl.searchParams.get('code_challenge');
  const code = `dc_code_${crypto.randomBytes(6).toString('hex')}`;
  const token = `dc_tok_${crypto.randomBytes(6).toString('hex')}`;

  mock.dcState.codes.set(code, { token, challenge: opts.tamperPkce ? 'WRONG_CHALLENGE' : challenge });
  mock.dcState.tokens.set(token, {
    user: opts.user,
    guilds: opts.guilds,
    hasGuildsScope: opts.hasGuildsScope !== false
  });

  const cbState = opts.tamperState ? 'FORGED_STATE_VALUE' : state;
  const cbRes = await httpManual(
    baseUrl,
    `/api/discord/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(cbState || '')}`,
    cookie
  );
  return { startRes, authUrl, cbRes, cookie: cbRes.cookie };
}

// Helper: execute full Telegram OIDC login flow against mock Telegram OIDC server
async function runTelegramOidcLogin(baseUrl, mock, opts) {
  let cookie = opts.initialCookie || '';
  const authRes = await httpManual(
    baseUrl,
    `/api/auth/telegram/authorize?redirect=true${opts.returnTo ? `&returnTo=${encodeURIComponent(opts.returnTo)}` : ''}`,
    cookie
  );
  cookie = authRes.cookie;
  const authUrl = new URL(authRes.location);
  const state = authUrl.searchParams.get('state');
  const nonce = authUrl.searchParams.get('nonce');
  const challenge = authUrl.searchParams.get('code_challenge');
  const code = `tg_code_${crypto.randomBytes(6).toString('hex')}`;

  mock.tgState.oidcCodes.set(code, {
    sub: opts.sub,
    username: opts.username,
    name: opts.name,
    nonce,
    challenge: opts.tamperPkce ? 'WRONG_CHALLENGE' : challenge
  });

  const cbState = opts.tamperState ? 'FORGED_TG_STATE' : state;
  const cbRes = await httpManual(
    baseUrl,
    `/api/auth/telegram/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(cbState || '')}`,
    cookie
  );
  return { authRes, authUrl, cbRes, cookie: cbRes.cookie };
}

async function main() {
  const dbBackup = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, 'utf8') : null;
  const mock = startMockProviders();
  await mock.start();

  let child = null;
  const baseUrl = SELF_HOST ? `http://127.0.0.1:${APP_PORT}` : process.env.TEST_BASE_URL;
  const tgSecret = `ephemeral_tg_sec_${crypto.randomBytes(8).toString('hex')}`;

  try {
    if (SELF_HOST) {
      const { publicKey } = crypto.generateKeyPairSync('ed25519');
      const pubHex = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('hex');

      const testEnv = {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: '.next-test',
        APP_URL: baseUrl,
        NEXT_PUBLIC_APP_URL: baseUrl,
        DISCORD_API_BASE_URL: `http://127.0.0.1:${MOCK_DISCORD_PORT}`,
        DISCORD_OAUTH_BASE_URL: `http://127.0.0.1:${MOCK_DISCORD_PORT}`,
        TELEGRAM_API_BASE_URL: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
        TELEGRAM_OIDC_BASE_URL: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
        DISCORD_CLIENT_ID: '1565501338597462099',
        DISCORD_CLIENT_SECRET: 'mock_discord_client_secret',
        DISCORD_BOT_TOKEN: 'mock_discord_bot_token',
        DISCORD_PUBLIC_KEY: pubHex,
        TELEGRAM_BOT_TOKEN: '9018720052:mock_telegram_bot_token',
        TELEGRAM_WEBHOOK_SECRET: tgSecret,
        TELEGRAM_OIDC_CLIENT_ID: '9018720052',
        TELEGRAM_OIDC_CLIENT_SECRET: 'mock_telegram_oidc_secret',
        SUPABASE_URL: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        SUPABASE_SECRET_KEY: ''
      };

      if (!SKIP_BUILD) {
        console.log('[INFO] Building isolated bundle in .next-test for identity & routing verification...');
        await new Promise((resolve, reject) => {
          const builder = spawn('./node_modules/.bin/next', ['build'], { env: testEnv, stdio: 'pipe' });
          let out = '';
          builder.stdout?.on('data', (d) => { out += d.toString(); });
          builder.stderr?.on('data', (d) => { out += d.toString(); });
          builder.on('close', (code) => {
            if (code === 0) resolve(true);
            else reject(new Error(`Build failed (${code}):\n${out.slice(-1500)}`));
          });
        });
      }

      console.log(`[INFO] Starting test Next.js server on ${baseUrl}...`);
      let childLogs = '';
      child = spawn('./node_modules/.bin/next', ['start', '-p', String(APP_PORT)], {
        env: testEnv,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      child.stdout?.on('data', (d) => { childLogs += d.toString(); });
      child.stderr?.on('data', (d) => { childLogs += d.toString(); });

      const ready = await waitForServer(baseUrl, 45000);
      if (!ready) {
        throw new Error(`Test server failed to start:\n${childLogs.slice(-1500)}`);
      }
    }

    console.log('\n===================================================================');
    console.log('COMMUNITY OS — IDENTITY, DISCOVERY & MEMBERSHIP ROUTING SUITE');
    console.log('===================================================================\n');

    // Setup: Sarah signs in, creates a 2nd community owned by Sarah with Discord + Telegram linked
    const sarahLogin = await httpJson(baseUrl, '/api/auth/login', 'POST', {
      email: 'sarah@communityos.org',
      password: 'Password123!'
    });
    const sarahCookie = sarahLogin.cookie;
    check(sarahLogin.res.status === 200 && Boolean(sarahCookie), 'Setup: Sarah signed in');

    const createSecond = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_community',
      payload: {
        name: 'Builders Guild Beta',
        description: 'Second community for multi-guild routing tests.',
        category: 'Engineering',
        ownerId: 'usr_sarah'
      }
    }, sarahCookie);
    const secondCommId = createSecond.data?.result?.id;
    check(createSecond.res.status === 200 && Boolean(secondCommId), 'Setup: Created second community Builders Guild Beta');

    const SECOND_DISCORD_GUILD_ID = 'guild_beta_88201';
    const SECOND_TG_CHAT_ID = '-1008820199';

    // Connect Discord guild to second community
    const dcConnSecond = await httpJson(baseUrl, '/api/discord/connect', 'POST', {
      communityId: secondCommId,
      serverId: SECOND_DISCORD_GUILD_ID,
      serverName: 'Builders Guild Beta Discord',
      channelId: 'chan_general_1'
    }, sarahCookie);
    check(dcConnSecond.res.status === 200 && dcConnSecond.data?.success, 'Setup: Connected Discord guild to Builders Guild Beta');

    // Connect Telegram group to second community via challenge + /connect CONNECT-TG-...
    const tgChallenge = await httpJson(baseUrl, '/api/telegram/challenge', 'POST', {
      communityId: secondCommId
    }, sarahCookie);
    const challengeCode = tgChallenge.data?.challenge?.code;
    check(Boolean(challengeCode), 'Setup: Issued Telegram group connection challenge');

    const tgHeaders = { 'x-telegram-bot-api-secret-token': tgSecret };
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:88001`, { status: 'administrator' });
    // Link Sarah's telegramId temporarily or use Sarah's already linked telegramId 99812311 if any; Sarah has tg_sarah_dev or check!
    // Actually let's check Sarah's telegramId via /api/auth/me
    const sarahMe = await httpJson(baseUrl, '/api/auth/me', 'GET', null, sarahCookie);
    const sarahTgId = sarahMe.data?.user?.identities?.telegramId || '111222333';
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${sarahTgId}`, { status: 'creator' });
    const prevSentIdxConnect = mock.tgState.sentMessages.length;
    const connectGroupWebhook = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 900101,
        message: {
          message_id: 1,
          chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
          from: { id: Number(sarahTgId), username: sarahMe.data?.user?.identities?.telegramUsername || 'sarah_dev' },
          text: `/connect ${challengeCode}`
        }
      },
      '',
      tgHeaders
    );
    const connectDispatched = mock.tgState.sentMessages.slice(prevSentIdxConnect).at(-1);
    const connectText = connectGroupWebhook.data?.replyText || connectGroupWebhook.data?.text || connectDispatched?.text || '';
    check(
      connectGroupWebhook.res.status === 200 && /Linked|Connected/i.test(connectText),
      'Setup: Bound Builders Guild Beta Telegram group via /connect challenge',
      connectText ? '' : `response=${JSON.stringify(connectGroupWebhook.data)}`
    );

    // -----------------------------------------------------------------------
    // TEST A: Discord User OAuth -> 1 Eligible Community -> Auto-Route
    // -----------------------------------------------------------------------
    console.log('\n--- Test A: Discord OAuth (1 Guild -> Direct Auto-Routing) ---');
    const testA = await runDiscordUserLogin(baseUrl, mock, {
      user: { id: 'dc_single_1001', username: 'single_dev', global_name: 'Single Dev', email: 'single_dev@example.com', verified: true },
      guilds: [
        { id: 'discord_guild_devforge', name: 'DevForge Guild' },
        { id: 'guild_unlinked_999', name: 'Unlinked Random Server' }
      ]
    });
    const scopeStr = testA.authUrl.searchParams.get('scope') || '';
    check(
      scopeStr.includes('identify') && scopeStr.includes('guilds') && scopeStr.includes('email'),
      'Test A: Discord OAuth requests identify, guilds, email scopes'
    );
    check(
      testA.authUrl.searchParams.get('code_challenge_method') === 'S256' && Boolean(testA.authUrl.searchParams.get('code_challenge')),
      'Test A: Discord OAuth uses PKCE S256'
    );
    check(
      isRedirect(testA.cbRes.res.status) &&
        testA.cbRes.location.includes('discovery=auto') &&
        testA.cbRes.location.includes('communityId=comm_devforge'),
      'Test A: 1 eligible Discord guild auto-routes directly to comm_devforge',
      `status=${testA.cbRes.res.status} location=${testA.cbRes.location}`
    );

    const discA = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, testA.cookie);
    check(
      discA.res.status === 200 &&
        discA.data?.discovery?.routingHint === 'single_community' &&
        discA.data?.discovery?.activeCommunityId === 'comm_devforge' &&
        discA.data?.discovery?.verifiedCommunities?.length === 1 &&
        discA.data?.discovery?.unintegratedDiscordGuilds?.some((g) => g.guildId === 'guild_unlinked_999'),
      'Test A: /api/member/discovery returns single_community + unintegratedDiscordGuilds'
    );

    const dataDevforgeA = await httpJson(baseUrl, '/api/data?communityId=comm_devforge', 'GET', null, testA.cookie);
    const dataSecondBlockedA = await httpJson(baseUrl, `/api/data?communityId=${secondCommId}`, 'GET', null, testA.cookie);
    check(dataDevforgeA.res.status === 200, 'Test A: Verified member can open comm_devforge');
    check(dataSecondBlockedA.res.status === 403, 'Test A: Verified member is denied (403) from unjoined community');

    // -----------------------------------------------------------------------
    // TEST B: Discord User belongs to 3 Servers (A integrated, B unintegrated, C integrated) -> Selector -> Select C loads C ONLY
    // -----------------------------------------------------------------------
    console.log('\n--- Test B: Discord OAuth (3 Guilds: A integrated, B unintegrated, C integrated -> Selector -> C Only) ---');
    // Create a unique request inside Community C (secondCommId) and confirm Community A requests don't leak into C
    const reqCRes = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_request',
      payload: {
        communityId: secondCommId,
        title: 'Beta Guild Exclusive Request',
        description: 'Only visible inside Server C.',
        category: 'Engineering',
        priority: 'high'
      }
    }, sarahCookie);
    check(reqCRes.res.status === 200, 'Setup: Created isolated request inside Server C');

    const testB = await runDiscordUserLogin(baseUrl, mock, {
      user: { id: 'dc_multi_2002', username: 'multi_dev', global_name: 'Multi Dev', email: 'multi_dev@example.com', verified: true },
      guilds: [
        { id: 'discord_guild_devforge', name: 'Server A (DevForge)' },
        { id: 'guild_unintegrated_b_777', name: 'Server B (Not Integrated)' },
        { id: SECOND_DISCORD_GUILD_ID, name: 'Server C (Builders Guild Beta)' }
      ]
    });
    check(
      isRedirect(testB.cbRes.res.status) && testB.cbRes.location.includes('discovery=select'),
      'Test B: 2 eligible Discord guilds route to discovery=select selector',
      `status=${testB.cbRes.res.status} location=${testB.cbRes.location}`
    );

    const discB = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, testB.cookie);
    const bIds = (discB.data?.discovery?.verifiedCommunities || []).map((v) => v.community.id);
    check(
      discB.data?.discovery?.routingHint === 'select_community' &&
        discB.data?.discovery?.activeCommunityId === null &&
        bIds.length === 2 &&
        bIds.includes('comm_devforge') &&
        bIds.includes(secondCommId) &&
        !bIds.includes('comm_civic') &&
        discB.data?.discovery?.unintegratedDiscordGuilds?.some((g) => g.guildId === 'guild_unintegrated_b_777' && g.reason === 'not_linked'),
      'Test B: Discovery shows ONLY Server A & Server C, flags Server B as unintegrated, and excludes comm_civic'
    );

    const dataBlankB = await httpJson(baseUrl, '/api/data?communityId=', 'GET', null, testB.cookie);
    check(
      dataBlankB.res.status === 200 &&
        dataBlankB.data?.data?.currentCommunity === null &&
        dataBlankB.data?.data?.communities?.length === 2,
      'Test B: /api/data with empty communityId does NOT guess or auto-select a single community'
    );

    const dataCOnly = await httpJson(baseUrl, `/api/data?communityId=${secondCommId}`, 'GET', null, testB.cookie);
    const reqsInC = dataCOnly.data?.data?.requests || [];
    check(
      dataCOnly.res.status === 200 &&
        dataCOnly.data?.data?.currentCommunity?.id === secondCommId &&
        reqsInC.length > 0 &&
        reqsInC.every((r) => r.communityId === secondCommId),
      'Test B: Selecting Server C loads Server C data ONLY (zero Server A leakage)'
    );

    const dataCivicBlockedB = await httpJson(baseUrl, '/api/data?communityId=comm_civic', 'GET', null, testB.cookie);
    check(dataCivicBlockedB.res.status === 403, 'Test B: Blocked from 3rd unjoined community comm_civic (403)');

    // Also link Telegram to this SAME Discord user account (Test D2: Same user on both platforms without duplicate accounts)
    const linkTgToDiscordUser = await runTelegramOidcLogin(baseUrl, mock, {
      initialCookie: testB.cookie,
      sub: '9910555',
      username: 'multi_dev_tg',
      name: 'Multi Dev'
    });
    const dualDisc = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, linkTgToDiscordUser.cookie);
    check(
      dualDisc.data?.discovery?.userId === discB.data?.discovery?.userId &&
        dualDisc.data?.discovery?.identities?.discordId === 'dc_multi_2002' &&
        dualDisc.data?.discovery?.identities?.telegramId === '9910555',
      'Test D2: Linking Telegram to authenticated Discord user preserves ONE Community OS userId with both external identities'
    );

    // -----------------------------------------------------------------------
    // TEST C: Telegram /hub inside linked group -> Cryptographic Ticket -> OIDC + getChatMember
    // -----------------------------------------------------------------------
    console.log('\n--- Test C: Telegram Group /hub Ticket + OIDC + getChatMember ---');
    const TG_USER_C_ID = '9910022';
    const prevSentIdxC = mock.tgState.sentMessages.length;
    const hubWebhookRes = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 900102,
        message: {
          message_id: 22,
          chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
          from: { id: Number(TG_USER_C_ID), username: 'tg_member_c', first_name: 'TG Member C' },
          text: '/hub'
        }
      },
      '',
      tgHeaders
    );
    const sentC = mock.tgState.sentMessages.slice(prevSentIdxC).at(-1);
    const replyText = hubWebhookRes.data?.replyText || hubWebhookRes.data?.text || sentC?.text || '';
    const markupJson = JSON.stringify(hubWebhookRes.data?.reply_markup || sentC?.reply_markup || {});
    const ticketMatch = (replyText + ' ' + markupJson).match(/ticket=([A-Za-z0-9_-]+)/);
    const rawTicketC = ticketMatch ? ticketMatch[1] : '';
    check(hubWebhookRes.res.status === 200 && Boolean(rawTicketC), 'Test C: /hub inside TG group issues cryptographic entry ticket');

    // Click entry ticket while unauthenticated -> must redirect to /api/auth/telegram/authorize & save pending cookie
    const entryPreAuth = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(rawTicketC)}`);
    check(
      isRedirect(entryPreAuth.res.status) && entryPreAuth.location.includes('/api/auth/telegram/authorize'),
      'Test C: Unauthenticated entry click redirects to Telegram OIDC authorize and sets pending ticket cookie',
      `status=${entryPreAuth.res.status} location=${entryPreAuth.location}`
    );

    // Complete OIDC with matching TG user, live mock getChatMember returns 'member'
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_USER_C_ID}`, { status: 'member' });
    const oidcResC = await runTelegramOidcLogin(baseUrl, mock, {
      initialCookie: entryPreAuth.cookie,
      sub: TG_USER_C_ID,
      username: 'tg_member_c',
      name: 'TG Member C'
    });
    check(
      isRedirect(oidcResC.cbRes.res.status) && oidcResC.cbRes.location.includes('/api/auth/telegram/entry'),
      'Test C: OIDC callback resumes pending Telegram group entry route',
      `status=${oidcResC.cbRes.res.status} location=${oidcResC.cbRes.location}`
    );

    const entryFinalC = await httpManual(baseUrl, oidcResC.cbRes.location, oidcResC.cookie);
    check(
      isRedirect(entryFinalC.res.status) &&
        entryFinalC.location.includes(`communityId=${secondCommId}`) &&
        entryFinalC.location.includes('entry_status=verified'),
      'Test C: Live getChatMember=member verifies membership and routes strictly to Builders Guild Beta',
      `status=${entryFinalC.res.status} location=${entryFinalC.location}`
    );

    const discC = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, entryFinalC.cookie);
    check(
      discC.data?.discovery?.verifiedCommunities?.length === 1 &&
        discC.data?.discovery?.verifiedCommunities[0].community.id === secondCommId &&
        discC.data?.discovery?.verifiedCommunities[0].verificationMethod === 'telegram_group_check',
      'Test C: Discovery contains ONLY the verified Telegram group community'
    );
    const blockedDevforgeC = await httpJson(baseUrl, '/api/data?communityId=comm_devforge', 'GET', null, entryFinalC.cookie);
    check(blockedDevforgeC.res.status === 403, 'Test C: TG group member denied access to unrelated comm_devforge (403)');

    // Test C2: Live getChatMember='left' denies entry cleanly
    const TG_USER_LEFT_ID = '9910033';
    const prevSentIdxLeft = mock.tgState.sentMessages.length;
    const hubLeft = await httpJson(baseUrl, '/api/telegram/webhook', 'POST', {
      update_id: 900103,
      message: {
        message_id: 23,
        chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
        from: { id: Number(TG_USER_LEFT_ID), username: 'tg_left_user' },
        text: '/hub'
      }
    }, '', tgHeaders);
    const sentLeft = mock.tgState.sentMessages.slice(prevSentIdxLeft).at(-1);
    const ticketLeft = ((hubLeft.data?.replyText || sentLeft?.text || '') + ' ' + JSON.stringify(hubLeft.data?.reply_markup || sentLeft?.reply_markup || {})).match(/ticket=([A-Za-z0-9_-]+)/)?.[1] || '';
    const oidcLeft = await runTelegramOidcLogin(baseUrl, mock, {
      sub: TG_USER_LEFT_ID,
      username: 'tg_left_user',
      name: 'TG Left User'
    });
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_USER_LEFT_ID}`, { status: 'left' });
    const entryLeft = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(ticketLeft)}`, oidcLeft.cookie);
    check(
      isRedirect(entryLeft.res.status) && entryLeft.location.includes('entry_status=left'),
      'Test C2: Live getChatMember=left denies entry with entry_status=left',
      `status=${entryLeft.res.status} location=${entryLeft.location}`
    );
    const blockedLeft = await httpJson(baseUrl, `/api/data?communityId=${secondCommId}`, 'GET', null, entryLeft.cookie);
    check(blockedLeft.res.status === 403, 'Test C2: Left user gets 403 on community data');

    // Test C3: Bot missing admin permission (403) records 'pending'
    const TG_USER_PEND_ID = '9910044';
    const prevSentIdxPend = mock.tgState.sentMessages.length;
    const hubPend = await httpJson(baseUrl, '/api/telegram/webhook', 'POST', {
      update_id: 900104,
      message: {
        message_id: 24,
        chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
        from: { id: Number(TG_USER_PEND_ID), username: 'tg_pending_user' },
        text: '/hub'
      }
    }, '', tgHeaders);
    const sentPend = mock.tgState.sentMessages.slice(prevSentIdxPend).at(-1);
    const ticketPend = ((hubPend.data?.replyText || sentPend?.text || '') + ' ' + JSON.stringify(hubPend.data?.reply_markup || sentPend?.reply_markup || {})).match(/ticket=([A-Za-z0-9_-]+)/)?.[1] || '';
    const oidcPend = await runTelegramOidcLogin(baseUrl, mock, {
      sub: TG_USER_PEND_ID,
      username: 'tg_pending_user',
      name: 'TG Pending User'
    });
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_USER_PEND_ID}`, {
      errorCode: 403,
      description: 'Forbidden: bot must be administrator'
    });
    const entryPend = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(ticketPend)}`, oidcPend.cookie);
    check(
      isRedirect(entryPend.res.status) && entryPend.location.includes('entry_status=pending'),
      'Test C3: Bot missing admin perms records pending verification (entry_status=pending)',
      `status=${entryPend.res.status} location=${entryPend.location}`
    );
    const discPend = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, entryPend.cookie);
    check(
      discPend.data?.discovery?.verifiedCommunities?.length === 0 &&
        discPend.data?.discovery?.inactiveMemberships?.some((m) => m.communityId === secondCommId && m.status === 'pending'),
      'Test C3: Pending membership is NOT treated as verified active access'
    );

    // -----------------------------------------------------------------------
    // TEST D: Direct Website Telegram Login (0 Verified Communities -> No Guessing)
    // -----------------------------------------------------------------------
    console.log('\n--- Test D: Direct Website Telegram Login (No Group Guessing) ---');
    const testD = await runTelegramOidcLogin(baseUrl, mock, {
      sub: '9910099',
      username: 'tg_direct_no_group',
      name: 'TG Direct User'
    });
    check(
      isRedirect(testD.cbRes.res.status) &&
        testD.cbRes.location.includes('discovery=none') &&
        !testD.cbRes.location.includes('comm_devforge'),
      'Test D: Direct TG login with 0 communities routes to discovery=none without guessing comm_devforge',
      `status=${testD.cbRes.res.status} location=${testD.cbRes.location}`
    );
    const discD = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, testD.cookie);
    const dataD = await httpJson(baseUrl, '/api/data?communityId=', 'GET', null, testD.cookie);
    check(
      discD.data?.discovery?.routingHint === 'no_community' &&
        discD.data?.discovery?.verifiedCommunities?.length === 0 &&
        dataD.data?.data?.currentCommunity === null &&
        dataD.data?.data?.communities?.length === 0,
      'Test D: /api/member/discovery and /api/data return zero guessed communities'
    );

    // -----------------------------------------------------------------------
    // TEST E: Owner Connection Guard + Duplicate Guild/Group Rejection (409)
    // -----------------------------------------------------------------------
    console.log('\n--- Test E: Owner Connection Security & Duplicate Binding Guard ---');
    const nonOwnerConnectDc = await httpJson(baseUrl, '/api/discord/connect', 'POST', {
      communityId: secondCommId,
      serverId: 'guild_hijack_999',
      serverName: 'Hijack'
    }, testA.cookie);
    check(nonOwnerConnectDc.res.status === 403, 'Test E: Non-owner rejected from Discord bot connect (403)');

    // Create a clean 3rd community (with 0 bots yet) to test duplicate Discord guild & TG group 409 Conflict without hitting plan caps
    const createThird = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_community',
      payload: {
        name: 'Builders Guild Gamma',
        description: 'Third community for duplicate binding guard check.',
        category: 'Engineering',
        ownerId: 'usr_sarah'
      }
    }, sarahCookie);
    const thirdCommId = createThird.data?.result?.id;

    // Bind comm_devforge's guild to thirdCommId -> must return 409 Conflict!
    const dupGuildThird = await httpJson(baseUrl, '/api/discord/connect', 'POST', {
      communityId: thirdCommId,
      serverId: 'discord_guild_devforge',
      serverName: 'Duplicate DevForge'
    }, sarahCookie);
    check(dupGuildThird.res.status === 409, 'Test E: Binding an already-linked Discord guild to another community returns 409 Conflict', `status=${dupGuildThird.res.status}`);

    const thirdTgChallenge = await httpJson(baseUrl, '/api/telegram/challenge', 'POST', {
      communityId: thirdCommId
    }, sarahCookie);
    const dupTgRes = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'verify_telegram_group',
      payload: {
        communityId: thirdCommId,
        code: thirdTgChallenge.data?.challenge?.code,
        chatId: 'tg_group_devforge',
        groupTitle: 'Duplicate DevForge TG'
      }
    }, sarahCookie);
    check(dupTgRes.res.status === 409, 'Test E: Binding an already-linked Telegram group to another community returns 409 Conflict', `status=${dupTgRes.res.status}`);

    // -----------------------------------------------------------------------
    // TEST F: Revocation, Historical Preservation & Re-Verification Rules
    // -----------------------------------------------------------------------
    console.log('\n--- Test F: Revocation, Soft Removal & Re-Verification ---');
    // F1: TG chat_member 'left' event revokes TG_USER_C_ID's access to secondCommId
    const chatMemberLeftRes = await httpJson(baseUrl, '/api/telegram/webhook', 'POST', {
      update_id: 900105,
      chat_member: {
        chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
        from: { id: 1 },
        new_chat_member: {
          user: { id: Number(TG_USER_C_ID), username: 'tg_member_c' },
          status: 'left'
        }
      }
    }, '', tgHeaders);
    check(chatMemberLeftRes.res.status === 200, 'Test F1: Processed Telegram chat_member=left update');

    const postLeaveDataC = await httpJson(baseUrl, `/api/data?communityId=${secondCommId}`, 'GET', null, entryFinalC.cookie);
    check(postLeaveDataC.res.status === 403, 'Test F1: Left Telegram member immediately loses web access (403)');

    // Rejoin in mock Telegram & re-verify via chat_member='member'
    const chatMemberJoinRes = await httpJson(baseUrl, '/api/telegram/webhook', 'POST', {
      update_id: 900106,
      chat_member: {
        chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
        from: { id: 1 },
        new_chat_member: {
          user: { id: Number(TG_USER_C_ID), username: 'tg_member_c' },
          status: 'member'
        }
      }
    }, '', tgHeaders);
    const postRejoinDataC = await httpJson(baseUrl, `/api/data?communityId=${secondCommId}`, 'GET', null, entryFinalC.cookie);
    check(
      chatMemberJoinRes.res.status === 200 && postRejoinDataC.res.status === 200,
      'Test F1: Rejoining group via chat_member=member restores access for previously left member'
    );

    // F2: Owner revokes TG_USER_C_ID -> status='removed' -> /hub entry cannot bypass owner block!
    const userCId = discC.data?.discovery?.userId;
    const ownerRevoke = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'revoke_member_access',
      payload: { communityId: secondCommId, targetUserId: userCId, reason: 'Policy violation' }
    }, sarahCookie);
    check(ownerRevoke.res.status === 200, 'Test F2: Owner revoked TG member access cleanly');

    const prevSentIdxRevoke = mock.tgState.sentMessages.length;
    const hubAfterRevoke = await httpJson(baseUrl, '/api/telegram/webhook', 'POST', {
      update_id: 900107,
      message: {
        message_id: 27,
        chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
        from: { id: Number(TG_USER_C_ID), username: 'tg_member_c' },
        text: '/hub'
      }
    }, '', tgHeaders);
    const sentRevoke = mock.tgState.sentMessages.slice(prevSentIdxRevoke).at(-1);
    const revokeReplyText = hubAfterRevoke.data?.replyText || hubAfterRevoke.data?.text || sentRevoke?.text || '';
    check(
      /removed|suspended|blocked|Denied/i.test(revokeReplyText),
      'Test F2: Removed member is blocked from minting /hub entry bypass in group'
    );

    const ownerReverify = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'reverify_member',
      payload: { communityId: secondCommId, targetUserId: userCId }
    }, sarahCookie);
    const postReinstateDataC = await httpJson(baseUrl, `/api/data?communityId=${secondCommId}`, 'GET', null, entryFinalC.cookie);
    check(
      ownerReverify.res.status === 200 && postReinstateDataC.res.status === 200,
      'Test F2: Owner reverify_member reinstates access cleanly'
    );

    // F3: Discord guild loss transitions membership to 'left' and preserves historical commitment
    const commitA = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_commitment',
      payload: {
        communityId: 'comm_devforge',
        agreedWhat: 'Preserve me after Discord guild departure',
        committedById: discA.data.discovery.userId,
        expectingDeliveryId: 'usr_sarah',
        deadline: new Date(Date.now() + 86400000).toISOString()
      }
    }, testA.cookie);
    const createdCommitId = commitA.data?.result?.id;
    check(commitA.res.status === 200 && Boolean(createdCommitId), 'Test F3: Created historical record before guild departure');

    const testADepart = await runDiscordUserLogin(baseUrl, mock, {
      initialCookie: testA.cookie,
      user: { id: 'dc_single_1001', username: 'single_dev', global_name: 'Single Dev', email: 'single_dev@example.com', verified: true },
      guilds: [] // departed guild_devforge_99182!
    });
    const postDepartDataA = await httpJson(baseUrl, '/api/data?communityId=comm_devforge', 'GET', null, testADepart.cookie);
    const sarahCommits = await httpJson(baseUrl, '/api/data?communityId=comm_devforge', 'GET', null, sarahCookie);
    check(postDepartDataA.res.status === 403, 'Test F3: Departed Discord member loses comm_devforge access (403)');
    check(
      (sarahCommits.data?.data?.commitments || []).some((c) => c.id === createdCommitId),
      'Test F3: Historical member commitment preserved in community records after departure'
    );

    // -----------------------------------------------------------------------
    // SECURITY VECTORS 1-10
    // -----------------------------------------------------------------------
    console.log('\n--- Security Vectors 1-10 ---');
    const sec1 = await runDiscordUserLogin(baseUrl, mock, {
      tamperState: true,
      user: { id: 'dc_sec_1', username: 'sec1', email: 'sec1@example.com', verified: true },
      guilds: []
    });
    check(sec1.cbRes.res.status >= 300 && sec1.cbRes.location.includes('discord_error'), 'Security 1: Forged Discord OAuth state rejected');

    const sec2Dc = await runDiscordUserLogin(baseUrl, mock, {
      tamperPkce: true,
      user: { id: 'dc_sec_2', username: 'sec2', email: 'sec2@example.com', verified: true },
      guilds: []
    });
    check(sec2Dc.cbRes.location.includes('discord_error'), 'Security 2a: Discord PKCE verification failure rejected');

    const sec2Tg = await runTelegramOidcLogin(baseUrl, mock, {
      tamperPkce: true,
      sub: '9910888',
      username: 'sec2_tg',
      name: 'Sec2 TG'
    });
    check(sec2Tg.cbRes.location.includes('auth_error'), 'Security 2b: Telegram OIDC PKCE failure rejected');

    // Security 3: Replay used Telegram /hub ticket (rawTicketC already consumed in Test C)
    const sec3 = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(rawTicketC)}`, entryFinalC.cookie);
    check(sec3.location.includes('entry_status=already_used'), 'Security 3: Reusing single-use Telegram entry ticket rejected (already_used)');

    // Security 4: Unknown / expired ticket rejected
    const sec4 = await httpManual(baseUrl, '/api/auth/telegram/entry?ticket=nonexistent_fake_ticket_token_123', entryFinalC.cookie);
    check(
      sec4.location.includes('entry_status=expired') ||
        sec4.location.includes('entry_status=invalid') ||
        sec4.location.includes('entry_status=not_found'),
      'Security 4: Invalid/expired Telegram ticket rejected',
      `location=${sec4.location}`
    );

    // Security 5: Stolen ticket used by DIFFERENT telegram_id rejected (mismatch)
    const prevSentIdxVictim = mock.tgState.sentMessages.length;
    const hubVictim = await httpJson(baseUrl, '/api/telegram/webhook', 'POST', {
      update_id: 900108,
      message: {
        message_id: 28,
        chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
        from: { id: 9910777, username: 'victim_tg' },
        text: '/hub'
      }
    }, '', tgHeaders);
    const sentVictim = mock.tgState.sentMessages.slice(prevSentIdxVictim).at(-1);
    const stolenTicket = ((hubVictim.data?.replyText || sentVictim?.text || '') + ' ' + JSON.stringify(hubVictim.data?.reply_markup || sentVictim?.reply_markup || {})).match(/ticket=([A-Za-z0-9_-]+)/)?.[1] || '';
    // Attacker (9910099 from Test D) tries to use victim's ticket!
    const sec5 = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(stolenTicket)}`, testD.cookie);
    check(sec5.location.includes('entry_status=mismatch'), 'Security 5: Stolen Telegram ticket rejected when OIDC telegram_id mismatches', `location=${sec5.location}`);

    // Security 6: Username spoofing (matching Sarah's TG/DC username with different external ID must NOT merge into usr_sarah)
    const sec6 = await runDiscordUserLogin(baseUrl, mock, {
      user: { id: 'dc_attacker_999999', username: 'sarah_dev', global_name: 'Sarah Impostor', email: 'impostor@example.com', verified: true },
      guilds: []
    });
    const sec6Disc = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, sec6.cookie);
    check(
      sec6Disc.data?.discovery?.userId !== 'usr_sarah',
      'Security 6: Matching external username alone NEVER links to Sarah account'
    );

    // Security 7: Unverified email matching Sarah's email must NOT merge into usr_sarah
    const sec7 = await runDiscordUserLogin(baseUrl, mock, {
      user: { id: 'dc_unverified_888888', username: 'random_unver', email: 'sarah@communityos.org', verified: false },
      guilds: []
    });
    const sec7Disc = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, sec7.cookie);
    check(
      sec7Disc.data?.discovery?.userId !== 'usr_sarah',
      'Security 7: Unverified Discord email NEVER auto-links to existing sarah@communityos.org account'
    );

    // Security 8: Cross-tenant POST /api/data mutation rejected (403)
    const sec8 = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_request',
      payload: {
        communityId: 'comm_civic',
        title: 'Cross-tenant injection attempt',
        description: 'Should fail 403',
        category: 'Engineering',
        priority: 'high'
      }
    }, testA.cookie);
    check(sec8.res.status === 403, 'Security 8: Cross-tenant POST /api/data blocked with 403');

    // Security 9: Non-owner trying revoke_member_access blocked (403)
    const sec9 = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'revoke_member_access',
      payload: { communityId: 'comm_devforge', targetUserId: 'usr_alex' }
    }, testA.cookie);
    check(sec9.res.status === 403, 'Security 9: Regular member blocked from revoking peers (403)');

    // Security 10: Cross-tenant GET /api/billing/subscription blocked (403) + missing communityId rejected (400)
    const sec10a = await httpJson(baseUrl, '/api/billing/subscription', 'GET', null, testA.cookie);
    const sec10b = await httpJson(baseUrl, '/api/billing/subscription?communityId=comm_civic', 'GET', null, testA.cookie);
    check(
      sec10a.res.status === 400 && sec10b.res.status === 403,
      'Security 10: /api/billing/subscription requires communityId (400) & enforces membership (403)'
    );

    console.log('\n===================================================================');
    console.log(`SUMMARY: ${passed} passed, ${failed} failed`);
    console.log('===================================================================');
    if (failed > 0) {
      console.error('Failed checks:', JSON.stringify(failures, null, 2));
      process.exitCode = 1;
    }
  } finally {
    if (child) {
      child.kill('SIGTERM');
    }
    await mock.stop();
    if (dbBackup !== null) {
      fs.writeFileSync(DB_PATH, dbBackup, 'utf8');
      console.log('[INFO] Restored data/community_os_db.json to pre-test snapshot.');
    }
  }
}

main().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
