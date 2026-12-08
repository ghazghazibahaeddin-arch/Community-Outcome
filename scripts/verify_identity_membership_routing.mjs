// Community OS — Automated Identity, Multi-Community Discovery & Membership Routing Verification Suite
// Tests E2E Scenarios A-F, Telegram Login Widget HMAC-SHA256 Auth, Hashed Persistent Sessions,
// Invite Codes, and Security Vectors against a real compiled Next.js server
// with local mock Discord OAuth/API + Telegram Bot API servers.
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

  // Mock Telegram Bot API + Telegram OIDC Provider (JWKS RS256/ES256/EdDSA + PKCE S256 token endpoint)
  const oidcKeyPair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const oidcJwk = {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid: 'mock-tg-oidc-1',
    ...crypto.createPublicKey(oidcKeyPair.publicKey).export({ format: 'jwk' })
  };

  const oidcEcPair = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const oidcEcJwk = {
    kty: 'EC',
    use: 'sig',
    alg: 'ES256',
    kid: 'mock-tg-es256-1',
    ...crypto.createPublicKey(oidcEcPair.publicKey).export({ format: 'jwk' })
  };

  const oidcEdPair = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const oidcEdJwk = {
    kty: 'OKP',
    use: 'sig',
    alg: 'EdDSA',
    kid: 'mock-tg-eddsa-1',
    ...crypto.createPublicKey(oidcEdPair.publicKey).export({ format: 'jwk' })
  };

  const tgState = {
    chatMembers: new Map(), // `${chatId}:${userId}` -> { status } | { errorCode, description }
    sentMessages: [], // captured outbound /bot.../sendMessage & editMessageText payloads
    oidcCodes: new Map() // code -> { challenge, nonce, sub, aud, username, name, tamperJwt, expired }
  };

  const signOidcJwt = (payload, tamperSig = false, alg = 'RS256') => {
    const kid = alg === 'ES256' ? oidcEcJwk.kid : alg === 'EdDSA' ? oidcEdJwk.kid : oidcJwk.kid;
    const headerB64 = Buffer.from(JSON.stringify({ alg, typ: 'JWT', kid })).toString('base64url');
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    let sigB64;
    if (alg === 'ES256') {
      sigB64 = crypto
        .sign('sha256', signingInput, { key: oidcEcPair.privateKey, dsaEncoding: 'ieee-p1363' })
        .toString('base64url');
    } else if (alg === 'EdDSA') {
      sigB64 = crypto.sign(null, signingInput, oidcEdPair.privateKey).toString('base64url');
    } else {
      const signer = crypto.createSign('SHA256');
      signer.update(signingInput);
      sigB64 = signer.sign(oidcKeyPair.privateKey, 'base64url');
    }
    if (tamperSig) {
      sigB64 = sigB64.slice(0, -4) + 'AAAA';
    }
    return `${headerB64}.${payloadB64}.${sigB64}`;
  };

  const telegramServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`);
    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;

    if (req.method === 'GET' && url.pathname === '/.well-known/jwks.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [oidcJwk, oidcEcJwk, oidcEdJwk] }));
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
      const nowSec = Math.floor(Date.now() / 1000);
      const idToken = signOidcJwt(
        {
          iss: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
          sub: entry.sub,
          aud: entry.aud || '9018720052',
          iat: nowSec,
          exp: entry.expired ? nowSec - 60 : nowSec + 3600,
          nonce: entry.nonce,
          name: entry.name,
          preferred_username: entry.username,
          username: entry.username
        },
        Boolean(entry.tamperJwt)
      );
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ token_type: 'Bearer', id_token: idToken }));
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
    signIdToken: signOidcJwt,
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

const MOCK_TELEGRAM_BOT_TOKEN = '9018720052:mock_telegram_bot_token';

// Helper: generate a genuine Telegram Login Widget HMAC-SHA256 signed payload
function signTelegramWidgetPayload(opts, botToken = MOCK_TELEGRAM_BOT_TOKEN) {
  const fields = {
    id: opts.id ?? opts.sub ?? '9910000',
    first_name: opts.firstName ?? opts.name ?? 'Telegram',
    ...(opts.lastName ? { last_name: opts.lastName } : {}),
    ...(opts.username ? { username: opts.username } : {}),
    ...(opts.photoUrl ? { photo_url: opts.photoUrl } : {}),
    auth_date: opts.authDate ?? Math.floor(Date.now() / 1000)
  };
  const checkPairs = ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date']
    .sort()
    .filter((k) => fields[k] !== undefined && fields[k] !== null && String(fields[k]) !== '')
    .map((k) => `${k}=${String(fields[k])}`);
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const hash = opts.tamperHash
    ? 'a'.repeat(64)
    : crypto.createHmac('sha256', secretKey).update(checkPairs.join('\n')).digest('hex');

  return {
    ...fields,
    id: /^\d+$/.test(String(fields.id)) ? Number(fields.id) : fields.id,
    hash
  };
}

// Helper: execute Telegram Login Widget login/link flow via POST JSON or GET redirect
async function runTelegramWidgetLogin(baseUrl, opts) {
  const cookie = opts.initialCookie || '';
  const payload = signTelegramWidgetPayload(opts);

  if (opts.method === 'GET') {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(payload)) {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    }
    if (opts.returnTo) qs.set('returnTo', opts.returnTo);
    if (opts.entryTicket) qs.set('entryTicket', opts.entryTicket);
    if (opts.inviteCode) qs.set('inviteCode', opts.inviteCode);
    const getRes = await httpManual(baseUrl, `/api/auth/telegram/login?${qs.toString()}`, cookie);
    return {
      res: getRes.res,
      data: null,
      location: getRes.location,
      cookie: getRes.cookie,
      setCookies: getSetCookies(getRes.res)
    };
  }

  const body = {
    ...payload,
    ...(opts.returnTo ? { returnTo: opts.returnTo } : {}),
    ...(opts.entryTicket ? { entryTicket: opts.entryTicket } : {}),
    ...(opts.inviteCode ? { inviteCode: opts.inviteCode } : {})
  };
  const postRes = await httpJson(baseUrl, '/api/auth/telegram/login', 'POST', body, cookie);
  return {
    res: postRes.res,
    data: postRes.data,
    location: postRes.data?.nextUrl || '',
    cookie: postRes.cookie,
    setCookies: getSetCookies(postRes.res)
  };
}

// Helper: execute new Telegram Login SDK (telegram-login.js) id_token flow:
// 1. GET /api/auth/telegram/config -> retrieves clientId, nonce + signed HttpOnly cos_tg_login_nonce cookie
// 2. Signs RS256 ID token JWT with payload.id (distinct from sub, matching live telegram-login.js)
// 3. POST /api/auth/telegram/login with { id_token }
async function runTelegramLoginSdk(baseUrl, mock, opts) {
  let cookie = opts.initialCookie || '';
  const cfgRes = await httpJson(baseUrl, '/api/auth/telegram/config', 'GET', null, cookie);
  cookie = opts.omitNonceCookie ? opts.initialCookie || '' : cfgRes.cookie;
  const nonce = cfgRes.data?.nonce || '';
  const clientId = String(cfgRes.data?.clientId || '9018720052');
  const nowSec = Math.floor(Date.now() / 1000);

  const idToken = mock.signIdToken(
    {
      iss: `http://127.0.0.1:${MOCK_TELEGRAM_PORT}`,
      sub: String(opts.sub || `oidc_sub_${opts.id || '9910666'}`),
      ...(opts.id !== undefined ? { id: /^\d+$/.test(String(opts.id)) ? Number(opts.id) : opts.id } : {}),
      aud: opts.wrongAudience ? '0000000000' : clientId,
      iat: nowSec,
      exp: opts.expired ? nowSec - 60 : nowSec + 3600,
      nonce: opts.wrongNonce ? 'WRONG_NONCE_VALUE' : nonce,
      name: opts.name || opts.firstName || 'TG SDK User',
      preferred_username: opts.username || 'tg_sdk_user',
      username: opts.username || 'tg_sdk_user'
    },
    Boolean(opts.tamperJwt),
    opts.alg || 'RS256'
  );

  const loginRes = await httpJson(
    baseUrl,
    '/api/auth/telegram/login',
    'POST',
    {
      id_token: idToken,
      ...(opts.intent ? { intent: opts.intent } : {}),
      ...(opts.returnTo ? { returnTo: opts.returnTo } : {}),
      ...(opts.entryTicket ? { entryTicket: opts.entryTicket } : {}),
      ...(opts.inviteCode ? { inviteCode: opts.inviteCode } : {})
    },
    cookie
  );

  return {
    cfgRes,
    idToken,
    res: loginRes.res,
    data: loginRes.data,
    cookie: loginRes.cookie,
    setCookies: getSetCookies(loginRes.res)
  };
}

async function main() {
  const dbBackup = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, 'utf8') : null;
  const mock = startMockProviders();
  await mock.start();

  let child = null;
  const baseUrl = SELF_HOST ? `http://127.0.0.1:${APP_PORT}` : process.env.TEST_BASE_URL;
  const tgSecret = `ephemeral_tg_sec_${crypto.randomBytes(8).toString('hex')}`;
  const whopSecret = `whsec_${crypto.randomBytes(24).toString('base64')}`;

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
        TELEGRAM_OIDC_CLIENT_ID: '9018720052',
        TELEGRAM_OIDC_CLIENT_SECRET: 'mock_tg_oidc_secret',
        DISCORD_CLIENT_ID: '1565501338597462099',
        DISCORD_CLIENT_SECRET: 'mock_discord_client_secret',
        DISCORD_BOT_TOKEN: 'mock_discord_bot_token',
        DISCORD_PUBLIC_KEY: pubHex,
        TELEGRAM_BOT_TOKEN: MOCK_TELEGRAM_BOT_TOKEN,
        TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot',
        TELEGRAM_WEBHOOK_SECRET: tgSecret,
        WHOP_WEBHOOK_SECRET: whopSecret,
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

    // Verify Telegram OIDC config & PKCE authorize endpoint
    const tgConfigRes = await httpJson(baseUrl, '/api/auth/telegram/config', 'GET');
    const tgConfigCookies = getSetCookies(tgConfigRes.res);
    const tgNonceCookie = tgConfigCookies.find((h) => h.startsWith('cos_tg_login_nonce=')) || '';
    const tgAuthorizePostRes = await httpJson(baseUrl, '/api/auth/telegram/authorize', 'POST', {});
    const tgAuthorizeGetRes = await httpManual(baseUrl, '/api/auth/telegram/authorize');
    check(
      tgConfigRes.res.status === 200 &&
        tgConfigRes.data?.isConfigured === true &&
        tgConfigRes.data?.authMode === 'telegram_oidc' &&
        tgConfigRes.data?.sdkUrl === 'https://telegram.org/js/telegram-login.js' &&
        tgConfigRes.data?.botUsername === 'CommunityOutcomeBot' &&
        Boolean(tgConfigRes.data?.nonce) &&
        Boolean(tgNonceCookie) &&
        String(tgConfigRes.data?.loginEndpoint || '').endsWith('/api/auth/telegram/login'),
      'Auth Config: /api/auth/telegram/config exposes Telegram OIDC config and signed HttpOnly nonce cookie'
    );
    check(
      tgAuthorizePostRes.res.status === 200 &&
        String(tgAuthorizePostRes.data?.authUrl || '').includes('code_challenge_method=S256') &&
        isRedirect(tgAuthorizeGetRes.res.status) &&
        tgAuthorizeGetRes.location.includes('client_id=9018720052') &&
        tgAuthorizeGetRes.location.includes('code_challenge_method=S256') &&
        !tgAuthorizeGetRes.location.includes('bot_id='),
      'Auth OIDC: /api/auth/telegram/authorize constructs PKCE S256 OIDC authorization URL without deprecated bot_id'
    );

    // Free plan caps Sarah at 1 community until upgraded to Pro
    const createSecondFreeBlocked = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_community',
      payload: {
        name: 'Builders Guild Beta',
        description: 'Should be blocked on Free plan before Whop Pro upgrade.',
        category: 'Engineering',
        ownerId: 'usr_sarah'
      }
    }, sarahCookie);
    check(
      createSecondFreeBlocked.res.status === 403,
      'Plan Cap: Free owner blocked from creating a 2nd community (403)'
    );

    // Upgrade Sarah workspace via signed Whop Standard Webhook so multi-community routing tests can create 2nd/3rd communities
    const whopEvtId = `evt_sarah_pro_${Date.now()}`;
    const whopTs = String(Math.floor(Date.now() / 1000));
    const whopRawBody = JSON.stringify({
      action: 'membership.went_valid',
      id: whopEvtId,
      data: {
        id: `sub_sarah_${Date.now()}`,
        plan_id: 'plan_EnLTk9EEABS5m',
        custom_metadata: { community_id: 'comm_devforge', owner_user_id: 'usr_sarah' }
      }
    });
    const whopKey = Buffer.from(whopSecret.replace(/^whsec_/, ''), 'base64');
    const whopSig = crypto.createHmac('sha256', whopKey).update(`${whopEvtId}.${whopTs}.${whopRawBody}`, 'utf8').digest('base64');
    const whopUpgradeRes = await fetch(`${baseUrl}/api/webhooks/whop`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': whopEvtId,
        'webhook-timestamp': whopTs,
        'webhook-signature': `v1,${whopSig}`
      },
      body: whopRawBody
    });
    check(whopUpgradeRes.status === 200, 'Setup: Upgraded Sarah workspace to Pro via signed Whop webhook');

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
    check(createSecond.res.status === 200 && Boolean(secondCommId), 'Setup: Created second community Builders Guild Beta after Pro upgrade');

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
    const linkTgToDiscordUser = await runTelegramLoginSdk(baseUrl, mock, {
      initialCookie: testB.cookie,
      id: '9910555',
      username: 'multi_dev_tg',
      firstName: 'Multi Dev',
      alg: 'ES256'
    });
    const dualDisc = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, linkTgToDiscordUser.cookie);
    check(
      linkTgToDiscordUser.res.status === 200 &&
        dualDisc.data?.discovery?.userId === discB.data?.discovery?.userId &&
        dualDisc.data?.discovery?.identities?.discordId === 'dc_multi_2002' &&
        dualDisc.data?.discovery?.identities?.telegramId === '9910555',
      'Test D2: Linking Telegram OIDC (ES256) to authenticated Discord user preserves ONE Community OS userId with both external identities'
    );

    // -----------------------------------------------------------------------
    // TEST C: Telegram /hub & /community inside linked group -> Cryptographic Ticket -> Login Widget + getChatMember
    // -----------------------------------------------------------------------
    console.log('\n--- Test C: Telegram Group /hub & /community Ticket + Login Widget + getChatMember ---');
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

    // Also test /community alias inside TG group
    const prevSentIdxAlias = mock.tgState.sentMessages.length;
    const commAliasWebhookRes = await httpJson(
      baseUrl,
      '/api/telegram/webhook',
      'POST',
      {
        update_id: 900112,
        message: {
          message_id: 220,
          chat: { id: Number(SECOND_TG_CHAT_ID), type: 'supergroup', title: 'Builders Guild Beta TG' },
          from: { id: Number(TG_USER_C_ID), username: 'tg_member_c', first_name: 'TG Member C' },
          text: '/community'
        }
      },
      '',
      tgHeaders
    );
    const sentAlias = mock.tgState.sentMessages.slice(prevSentIdxAlias).at(-1);
    const aliasMarkup = JSON.stringify(commAliasWebhookRes.data?.reply_markup || sentAlias?.reply_markup || {});
    const aliasTicketMatch = ((commAliasWebhookRes.data?.replyText || sentAlias?.text || '') + ' ' + aliasMarkup).match(/ticket=([A-Za-z0-9_-]+)/);
    check(
      commAliasWebhookRes.res.status === 200 && Boolean(aliasTicketMatch?.[1]),
      'Test C0: /community inside TG group also issues cryptographic entry ticket'
    );

    // Click entry ticket while unauthenticated -> must redirect to Login Widget UI (NOT oauth.telegram.org or authorize) & save pending cookie
    const entryPreAuth = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(rawTicketC)}`);
    check(
      isRedirect(entryPreAuth.res.status) &&
        entryPreAuth.location.includes('auth_required=telegram') &&
        entryPreAuth.location.includes('entryTicket=') &&
        !entryPreAuth.location.includes('oauth.telegram.org') &&
        !entryPreAuth.location.includes('/api/auth/telegram/authorize'),
      'Test C: Unauthenticated entry click redirects to Telegram Login Widget prompt and preserves pending ticket cookie',
      `status=${entryPreAuth.res.status} location=${entryPreAuth.location}`
    );

    // Complete Telegram OIDC with matching TG user, live mock getChatMember returns 'member'
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_USER_C_ID}`, { status: 'member' });
    const widgetResC = await runTelegramLoginSdk(baseUrl, mock, {
      initialCookie: entryPreAuth.cookie,
      id: TG_USER_C_ID,
      username: 'tg_member_c',
      firstName: 'TG Member C'
    });
    check(
      widgetResC.res.status === 200 && widgetResC.data?.nextUrl?.includes('/api/auth/telegram/entry'),
      'Test C: Telegram OIDC resumes pending Telegram group entry route',
      `status=${widgetResC.res.status} nextUrl=${widgetResC.data?.nextUrl}`
    );

    const entryFinalC = await httpManual(baseUrl, widgetResC.data.nextUrl, widgetResC.cookie);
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
    const widgetLeft = await runTelegramLoginSdk(baseUrl, mock, {
      id: TG_USER_LEFT_ID,
      username: 'tg_left_user',
      firstName: 'TG Left User'
    });
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_USER_LEFT_ID}`, { status: 'left' });
    const entryLeft = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(ticketLeft)}`, widgetLeft.cookie);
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
    const widgetPend = await runTelegramLoginSdk(baseUrl, mock, {
      id: TG_USER_PEND_ID,
      username: 'tg_pending_user',
      firstName: 'TG Pending User'
    });
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_USER_PEND_ID}`, {
      errorCode: 403,
      description: 'Forbidden: bot must be administrator'
    });
    const entryPend = await httpManual(baseUrl, `/api/auth/telegram/entry?ticket=${encodeURIComponent(ticketPend)}`, widgetPend.cookie);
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
    // TEST D: Direct Website Telegram OIDC Login (0 Verified Communities -> No Guessing) + Hashed Sessions + Logout
    // -----------------------------------------------------------------------
    console.log('\n--- Test D: Direct Website Telegram OIDC Login, Hashed Persistent Sessions & Logout ---');
    const testD = await runTelegramLoginSdk(baseUrl, mock, {
      id: '9910099',
      username: 'tg_direct_no_group',
      firstName: 'TG Direct User',
      alg: 'EdDSA'
    });
    check(
      testD.res.status === 200 &&
        String(testD.data?.nextUrl || '').includes('discovery=none') &&
        !String(testD.data?.nextUrl || '').includes('comm_devforge'),
      'Test D: Direct TG OIDC (EdDSA) login with 0 communities routes to discovery=none without guessing comm_devforge',
      `status=${testD.res.status} nextUrl=${testD.data?.nextUrl}`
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

    // Verify cookie security flags & hashed session persistence in DB
    const tgSetCookieHeader = testD.setCookies.find((h) => h.startsWith('community_os_session=')) || '';
    const rawSessionMatch = testD.cookie.match(/community_os_session=([^;]+)/);
    const rawSessionTokenD = rawSessionMatch ? rawSessionMatch[1] : '';
    const expectedHashD = rawSessionTokenD ? crypto.createHash('sha256').update(rawSessionTokenD).digest('hex') : '';
    const persistedDbAfterLogin = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    const storedSessionD = (persistedDbAfterLogin.sessions || []).find((s) => s.tokenHash === expectedHashD);
    check(
      /HttpOnly/i.test(tgSetCookieHeader) &&
        /SameSite=Lax/i.test(tgSetCookieHeader) &&
        /Path=\//i.test(tgSetCookieHeader) &&
        /Max-Age=\d+/i.test(tgSetCookieHeader) &&
        /Expires=/i.test(tgSetCookieHeader),
      'Session Cookie: Set-Cookie enforces HttpOnly, SameSite=Lax, Path=/, Max-Age, Expires',
      tgSetCookieHeader
    );
    check(
      Boolean(storedSessionD) &&
        !storedSessionD.token &&
        storedSessionD.provider === 'telegram' &&
        storedSessionD.externalUserId === '9910099' &&
        Boolean(storedSessionD.expiresAt) &&
        Boolean(storedSessionD.absoluteExpiresAt),
      'Session Security: DB stores SHA-256 tokenHash ONLY (never plaintext token) with expiry & provider metadata'
    );

    // Verify GET /api/auth/me works with persistent cookie, then logout revokes session & clears cookie
    const meBeforeLogout = await httpJson(baseUrl, '/api/auth/me', 'GET', null, testD.cookie);
    check(
      meBeforeLogout.res.status === 200 && meBeforeLogout.data?.user?.identities?.telegramId === '9910099',
      'Session Persistence: /api/auth/me authenticates using persistent session cookie'
    );

    const logoutRes = await httpJson(baseUrl, '/api/auth/logout', 'POST', {}, testD.cookie);
    const logoutSetCookie = getSetCookies(logoutRes.res).find((h) => h.startsWith('community_os_session=')) || '';
    const meAfterLogout = await httpJson(baseUrl, '/api/auth/me', 'GET', null, testD.cookie);
    const discoveryAfterLogout = await httpJson(baseUrl, '/api/member/discovery', 'GET', null, testD.cookie);
    check(
      logoutRes.res.status === 200 &&
        /Max-Age=0/i.test(logoutSetCookie) &&
        meAfterLogout.res.status === 200 &&
        meAfterLogout.data?.authenticated === false &&
        meAfterLogout.data?.user === null &&
        discoveryAfterLogout.res.status === 401,
      'Session Logout: /api/auth/logout clears cookie (Max-Age=0), /api/auth/me returns authenticated:false, and /api/member/discovery rejects old token (401)'
    );

    // Re-login via PKCE S256 OIDC /authorize -> /callback redirect flow
    const pkceInit = await httpManual(baseUrl, '/api/auth/telegram/authorize?returnTo=/l/devforge-hub');
    const pkceAuthUrl = new URL(pkceInit.location);
    const pkceCode = `tg_pkce_${crypto.randomBytes(6).toString('hex')}`;
    mock.tgState.oidcCodes.set(pkceCode, {
      challenge: pkceAuthUrl.searchParams.get('code_challenge'),
      nonce: pkceAuthUrl.searchParams.get('nonce'),
      sub: '9910099',
      aud: pkceAuthUrl.searchParams.get('client_id'),
      username: 'tg_direct_no_group',
      name: 'TG Direct User'
    });
    const pkceCbRes = await httpManual(
      baseUrl,
      `/api/auth/telegram/callback?code=${encodeURIComponent(pkceCode)}&state=${encodeURIComponent(pkceAuthUrl.searchParams.get('state') || '')}`,
      pkceInit.cookie
    );
    const meAfterRelogin = await httpJson(baseUrl, '/api/auth/me', 'GET', null, pkceCbRes.cookie);
    check(
      isRedirect(pkceCbRes.res.status) &&
        pkceCbRes.location.includes('/l/devforge-hub') &&
        !pkceCbRes.location.includes('token=') &&
        meAfterRelogin.res.status === 200 &&
        meAfterRelogin.data?.user?.identities?.telegramId === '9910099',
      'Telegram OIDC PKCE Flow: /authorize -> /callback verifies S256 PKCE, JWKS id_token + nonce, and issues HttpOnly session without leaking tokens in URL'
    );
    // Keep fresh cookie on testD for downstream tests (e.g. Security 5)
    testD.cookie = pkceCbRes.cookie;

    // -----------------------------------------------------------------------
    // TEST D-OIDC: Telegram OIDC id_token (RS256) & 410 on Deprecated Widget Payload
    // -----------------------------------------------------------------------
    console.log('\n--- Test D-OIDC: Telegram OIDC SDK id_token & Deprecated Widget Rejection ---');
    const oidcSuccess = await runTelegramLoginSdk(baseUrl, mock, {
      id: 9910666,
      username: 'tg_oidc_builder',
      name: 'Tariq OIDC'
    });
    const meOidc = await httpJson(baseUrl, '/api/auth/me', 'GET', null, oidcSuccess.cookie);
    check(
      oidcSuccess.res.status === 200 &&
        oidcSuccess.data?.authMethod === 'telegram_oidc_id_token' &&
        String(oidcSuccess.data?.nextUrl || '').includes('discovery=none') &&
        meOidc.data?.authenticated === true &&
        meOidc.data?.user?.identities?.telegramId === '9910666',
      'Telegram OIDC SDK: POST /api/auth/telegram/login verifies RS256 JWKS id_token + nonce and persists session',
      `status=${oidcSuccess.res.status} data=${JSON.stringify(oidcSuccess.data)} me=${JSON.stringify(meOidc.data)}`
    );

    const retiredWidgetRes = await httpJson(
      baseUrl,
      '/api/auth/telegram/login',
      'POST',
      signTelegramWidgetPayload({ id: 9910666, username: 'tg_widget_builder', firstName: 'Tariq' })
    );
    check(
      retiredWidgetRes.res.status === 410,
      'Auth Retire: Deprecated Login Widget HMAC payload to /api/auth/telegram/login rejected with 410 Gone'
    );

    const badCbStateRes = await httpManual(baseUrl, '/api/auth/telegram/callback?code=legacy_oidc_code&state=forged_state');
    check(
      isRedirect(badCbStateRes.res.status) && badCbStateRes.location.includes('auth_error='),
      'Auth OIDC Callback: Forged or missing state on /api/auth/telegram/callback redirects cleanly with auth_error'
    );

    // -----------------------------------------------------------------------
    // TEST D3: Invite Code Validation & Group-Membership Verification Gate
    // -----------------------------------------------------------------------
    console.log('\n--- Test D3: Invite Code Pre-Check & requireGroupVerification Gate ---');
    const createInviteRes = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'create_invite_code',
      payload: {
        communityId: secondCommId,
        label: 'Verified TG Group Invite',
        maxUses: 5,
        expiresDays: 7,
        requireGroupVerification: true
      }
    }, sarahCookie);
    const createdInviteCode = createInviteRes.data?.result?.code;
    check(
      createInviteRes.res.status === 200 && Boolean(createdInviteCode) && createInviteRes.data?.result?.requireGroupVerification === true,
      'Test D3: Owner created group-verified invite code'
    );

    const validateInviteRes = await httpJson(baseUrl, `/api/data?validateInvite=${encodeURIComponent(createdInviteCode)}`, 'GET');
    check(
      validateInviteRes.res.status === 200 &&
        validateInviteRes.data?.inviteValidation?.valid === true &&
        validateInviteRes.data?.inviteValidation?.communityId === secondCommId &&
        validateInviteRes.data?.inviteValidation?.requireGroupVerification === true,
      'Test D3: GET /api/data?validateInvite returns valid community metadata'
    );

    // Test user 9910099 (currently NOT in Telegram group) tries redeeming group-verified invite -> blocked!
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:9910099`, { status: 'left' });
    const redeemDenied = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'redeem_invite_code',
      payload: { code: createdInviteCode }
    }, testD.cookie);
    check(
      redeemDenied.res.status === 403,
      'Test D3: Group-verified invite code rejects user when live Telegram getChatMember returns left (403)'
    );

    // User 9910088 joins the Telegram group -> redeeming invite succeeds!
    const TG_INVITE_USER_ID = '9910088';
    const inviteUserLogin = await runTelegramLoginSdk(baseUrl, mock, {
      id: TG_INVITE_USER_ID,
      username: 'tg_invite_member',
      firstName: 'TG Invite Member'
    });
    mock.tgState.chatMembers.set(`${SECOND_TG_CHAT_ID}:${TG_INVITE_USER_ID}`, { status: 'member' });
    const redeemAllowed = await httpJson(baseUrl, '/api/data', 'POST', {
      action: 'redeem_invite_code',
      payload: { code: createdInviteCode }
    }, inviteUserLogin.cookie);
    check(
      redeemAllowed.res.status === 200 && redeemAllowed.data?.result?.community?.id === secondCommId,
      'Test D3: Group-verified invite code admits user once live Telegram getChatMember confirms membership'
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

    const sec2TgSig = await runTelegramLoginSdk(baseUrl, mock, {
      tamperJwt: true,
      id: '9910888',
      username: 'sec2_tg',
      firstName: 'Sec2 TG'
    });
    check(sec2TgSig.res.status === 401, 'Security 2b: Tampered Telegram OIDC JWT signature rejected (401)');

    const sec2TgExpired = await runTelegramLoginSdk(baseUrl, mock, {
      id: '9910889',
      username: 'sec2_stale',
      firstName: 'Expired TG',
      expired: true
    });
    check(sec2TgExpired.res.status === 401, 'Security 2c: Expired Telegram OIDC id_token rejected (401)');

    const sec2TgWrongNonce = await runTelegramLoginSdk(baseUrl, mock, {
      id: '9910890',
      username: 'sec2_nonce',
      firstName: 'WrongNonce TG',
      wrongNonce: true
    });
    check(sec2TgWrongNonce.res.status === 401, 'Security 2d: Mismatched OIDC nonce rejected (401)');

    const sec2TgInvalidId = await runTelegramLoginSdk(baseUrl, mock, {
      sub: 'not_numeric_sub',
      id: 'not_numeric_id',
      username: 'sec2_badid',
      firstName: 'BadId TG'
    });
    check(sec2TgInvalidId.res.status === 400, 'Security 2e: Non-numeric Telegram OIDC id/sub rejected (400)');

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
