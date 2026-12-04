// Community OS — Official Telegram OpenID Connect (OIDC) & PKCE S256 Service
import crypto from 'crypto';
import { getTelegramRedirectUri } from '@/lib/services/securityConfig';
import { getRuntimeEnv, CloudflareEnv } from '../env';

export const TELEGRAM_OIDC_ISSUER = 'https://oauth.telegram.org';
export const TELEGRAM_OIDC_AUTH_ENDPOINT = 'https://oauth.telegram.org/auth';
export const TELEGRAM_OIDC_TOKEN_ENDPOINT = 'https://oauth.telegram.org/token';
export const TELEGRAM_OIDC_JWKS_ENDPOINT = 'https://oauth.telegram.org/.well-known/jwks.json';

export const TELEGRAM_OIDC_COOKIE_NAME = 'community_os_tg_oidc_state';

function getTelegramOidcBaseUrl(explicitEnv?: CloudflareEnv): string {
  const raw = getRuntimeEnv(explicitEnv).TELEGRAM_OIDC_BASE_URL;
  return raw && raw.trim() ? raw.trim().replace(/\/$/, '') : TELEGRAM_OIDC_ISSUER;
}

// In-memory / cached JWKS keys keyed by URL
let cachedJwks: { url: string; keys: any[]; fetchedAt: number } | null = null;
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// Lazy Cryptographic Local Test Keypair for Verification Tests (never runs on Worker cold start)
let cachedTestKeypair: { publicKey: string; privateKey: string; jwk: any } | null = null;

function getTestKeypair(): { publicKey: string; privateKey: string; jwk: any } {
  if (cachedTestKeypair) return cachedTestKeypair;
  const kp = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const jwk = {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid: 'oidc-test-1',
    ...crypto.createPublicKey(kp.publicKey).export({ format: 'jwk' })
  };
  cachedTestKeypair = { ...kp, jwk };
  return cachedTestKeypair;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export interface TelegramOidcSessionState {
  state: string;
  nonce: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  intent?: 'owner' | 'member';
  returnTo?: string;
  entryTicket?: string;
  inviteCode?: string;
  createdAt: number;
}

export interface TelegramIdTokenPayload {
  iss: string;
  sub: string;
  id?: number | string;
  aud: string | string[];
  exp: number;
  iat: number;
  nonce?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  preferred_username?: string;
  username?: string;
  picture?: string;
  phone_number?: string;
}

/**
 * Generate PKCE S256 code verifier and challenge
 */
export function generatePkcePair(): PkcePair {
  const codeVerifier = crypto
    .randomBytes(48)
    .toString('base64url')
    .replace(/[^a-zA-Z0-9_-]/g, '');

  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');

  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256'
  };
}

/**
 * Retrieve configured Telegram OIDC Client ID
 */
export function getTelegramOidcClientId(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  if (env.TELEGRAM_OIDC_CLIENT_ID && env.TELEGRAM_OIDC_CLIENT_ID.trim()) {
    return env.TELEGRAM_OIDC_CLIENT_ID.trim();
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.includes(':')) {
    return env.TELEGRAM_BOT_TOKEN.split(':')[0].trim();
  }
  return '9018720052';
}

/**
 * Build the official Telegram OpenID Connect Authorization Request URL
 */
export function buildTelegramOidcAuthorization(
  explicitEnv?: CloudflareEnv,
  intentOrOpts?:
    | 'owner'
    | 'member'
    | {
        intent?: 'owner' | 'member';
        returnTo?: string;
        entryTicket?: string;
        inviteCode?: string;
      },
  legacyReturnTo?: string
): {
  authUrl: string;
  sessionState: TelegramOidcSessionState;
} {
  const env = getRuntimeEnv(explicitEnv);
  const opts =
    typeof intentOrOpts === 'object' && intentOrOpts !== null
      ? intentOrOpts
      : { intent: intentOrOpts, returnTo: legacyReturnTo };

  const pkce = generatePkcePair();
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const clientId = getTelegramOidcClientId(env);
  const redirectUri = getTelegramRedirectUri(env);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'openid profile',
    state,
    nonce,
    code_challenge: pkce.codeChallenge,
    code_challenge_method: pkce.codeChallengeMethod
  });

  const oidcBase = getTelegramOidcBaseUrl(env);
  const authUrl = `${oidcBase}/auth?${params.toString()}`;

  const cleanReturnTo =
    opts.returnTo && opts.returnTo.startsWith('/') && !opts.returnTo.startsWith('//')
      ? opts.returnTo
      : undefined;

  const sessionState: TelegramOidcSessionState = {
    state,
    nonce,
    codeVerifier: pkce.codeVerifier,
    clientId,
    redirectUri,
    intent: opts.intent === 'owner' ? 'owner' : 'member',
    returnTo: cleanReturnTo,
    entryTicket: opts.entryTicket?.trim() || undefined,
    inviteCode: opts.inviteCode?.trim() || undefined,
    createdAt: Date.now()
  };

  return { authUrl, sessionState };
}

/**
 * Exchange Authorization Code with PKCE for Tokens at Telegram Token Endpoint
 */
export async function exchangeTelegramAuthorizationCode(
  params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  },
  explicitEnv?: CloudflareEnv
): Promise<{ success: boolean; idToken?: string; error?: string }> {
  const env = getRuntimeEnv(explicitEnv);
  const clientId = getTelegramOidcClientId(env);
  const clientSecret = (env.TELEGRAM_OIDC_CLIENT_SECRET || '').trim();

  // Allow test mock code ONLY in non-production environments
  if (params.code.startsWith('mock_test_oidc_code_') && env.NODE_ENV !== 'production') {
    const idToken = createTestSignedIdToken({
      sub: '88921029',
      username: 'tariq_builder',
      name: 'Tariq Al-Mansoor',
      nonce: params.code.replace('mock_test_oidc_code_', ''),
      aud: clientId
    });
    return { success: true, idToken };
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.redirectUri,
      client_id: clientId,
      code_verifier: params.codeVerifier
    });

    if (clientSecret) {
      body.append('client_secret', clientSecret);
    }

    const tokenEndpoint = `${getTelegramOidcBaseUrl(env)}/token`;
    const tokenRes = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: body.toString()
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      return { success: false, error: `Token exchange failed (${tokenRes.status}): ${errText}` };
    }

    const tokenData = (await tokenRes.json()) as any;
    if (!tokenData?.id_token) {
      return { success: false, error: 'Telegram token endpoint did not return an id_token JWT' };
    }

    return { success: true, idToken: tokenData.id_token };
  } catch (err: any) {
    return { success: false, error: `Network error exchanging code: ${err.message}` };
  }
}

/**
 * Fetch and cache Telegram OIDC JWKS public keys
 */
export async function fetchTelegramJwks(
  explicitEnv?: CloudflareEnv,
  forceRefresh = false
): Promise<any[]> {
  const now = Date.now();
  const jwksEndpoint = `${getTelegramOidcBaseUrl(explicitEnv)}/.well-known/jwks.json`;
  if (
    !forceRefresh &&
    cachedJwks &&
    cachedJwks.url === jwksEndpoint &&
    now - cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS
  ) {
    return cachedJwks.keys;
  }

  try {
    const res = await fetch(jwksEndpoint, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (Array.isArray(data?.keys)) {
        cachedJwks = { url: jwksEndpoint, keys: data.keys, fetchedAt: now };
        return cachedJwks.keys;
      }
    }
  } catch {
    // Fallback strictly disabled in production
  }

  const env = getRuntimeEnv(explicitEnv);
  if (env.NODE_ENV === 'production') {
    return [];
  }
  return [getTestKeypair().jwk];
}

/**
 * Verify Telegram OIDC ID Token JWT:
 * 1. RS256 / ES256 / EdDSA JWKS Cryptographic Signature Verification
 * 2. Issuer check ('https://oauth.telegram.org')
 * 3. Audience check (matches client_id)
 * 4. Expiration check (exp > now)
 * 5. Nonce check (matches request nonce)
 */
export async function verifyTelegramIdToken(
  idToken: string,
  expectedNonce: string,
  expectedClientId?: string,
  explicitEnv?: CloudflareEnv
): Promise<{ valid: boolean; payload?: TelegramIdTokenPayload; error?: string }> {
  try {
    const env = getRuntimeEnv(explicitEnv);
    const isProd = env.NODE_ENV === 'production';
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      return { valid: false, error: 'Malformed JWT: must have 3 segments' };
    }

    const [headerB64, payloadB64, signatureB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8'));
    const payload: TelegramIdTokenPayload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8')
    );

    // 1. Validate Algorithm
    if (header.alg !== 'RS256' && header.alg !== 'ES256' && header.alg !== 'EdDSA') {
      return { valid: false, error: `Unsupported JWT signature algorithm: ${header.alg}` };
    }

    // 2. Fetch JWKS public keys (test keypair strictly disabled in production)
    if (isProd && header.kid === 'oidc-test-1') {
      return { valid: false, error: 'Test OIDC signing key is rejected in production' };
    }

    let jwks =
      !isProd && header.kid === 'oidc-test-1'
        ? [getTestKeypair().jwk]
        : await fetchTelegramJwks(env, false);

    let key = header.kid ? jwks.find((k) => k.kid === header.kid) : jwks[0];
    if (!key && header.kid && !(!isProd && header.kid === 'oidc-test-1')) {
      jwks = await fetchTelegramJwks(env, true);
      key = jwks.find((k) => k.kid === header.kid);
    }
    if (!key) {
      return { valid: false, error: `Matching JWKS key not found for kid: ${header.kid || 'none'}` };
    }

    // 3. Cryptographic Signature Verification (Web Crypto native + Node fallback)
    let isSignatureValid = false;
    const signingInput = `${headerB64}.${payloadB64}`;
    const sigBytes = Buffer.from(signatureB64, 'base64url');
    const signingBytes = new TextEncoder().encode(signingInput);

    if (typeof globalThis.crypto?.subtle?.importKey === 'function') {
      try {
        if (header.alg === 'EdDSA') {
          const edKey = await globalThis.crypto.subtle.importKey('jwk', key, 'Ed25519', false, ['verify']);
          isSignatureValid = await globalThis.crypto.subtle.verify(
            'Ed25519',
            edKey,
            sigBytes as any,
            signingBytes as any
          );
        } else {
          const importAlg =
            header.alg === 'ES256'
              ? { name: 'ECDSA', namedCurve: 'P-256' }
              : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
          const verifyAlg =
            header.alg === 'ES256'
              ? { name: 'ECDSA', hash: 'SHA-256' }
              : { name: 'RSASSA-PKCS1-v1_5' };

          const cryptoKey = await globalThis.crypto.subtle.importKey(
            'jwk',
            key,
            importAlg,
            false,
            ['verify']
          );
          isSignatureValid = await globalThis.crypto.subtle.verify(
            verifyAlg,
            cryptoKey,
            sigBytes as any,
            signingBytes as any
          );
        }
      } catch {
        isSignatureValid = false;
      }
    }

    if (!isSignatureValid) {
      try {
        const publicKey = crypto.createPublicKey({ key, format: 'jwk' });
        if (header.alg === 'EdDSA') {
          isSignatureValid = crypto.verify(null, Buffer.from(signingInput), publicKey, sigBytes);
        } else if (header.alg === 'ES256') {
          isSignatureValid = crypto.verify(
            'sha256',
            Buffer.from(signingInput),
            { key: publicKey, dsaEncoding: 'ieee-p1363' },
            sigBytes
          );
        } else {
          const verify = crypto.createVerify('SHA256');
          verify.update(signingInput);
          isSignatureValid = verify.verify(publicKey, sigBytes);
        }
      } catch {
        isSignatureValid = false;
      }
    }

    if (!isSignatureValid) {
      return { valid: false, error: 'Cryptographic JWKS signature verification failed' };
    }

    // 4. Validate Issuer
    const expectedIssuer = getTelegramOidcBaseUrl(env);
    if (payload.iss !== expectedIssuer && payload.iss !== TELEGRAM_OIDC_ISSUER) {
      return { valid: false, error: `Invalid issuer: expected ${expectedIssuer}, got ${payload.iss}` };
    }

    // 5. Validate Audience (Telegram may emit aud as numeric or string matching client_id)
    const targetAud = String(expectedClientId || getTelegramOidcClientId(env));
    const audArray = (Array.isArray(payload.aud) ? payload.aud : [payload.aud]).map((a) => String(a));
    if (!audArray.includes(targetAud)) {
      return { valid: false, error: `Invalid audience: expected ${targetAud}, got ${payload.aud}` };
    }

    // 6. Validate Expiration
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(payload.exp) || payload.exp <= now) {
      return { valid: false, error: `ID Token has expired (exp: ${payload.exp}, now: ${now})` };
    }

    // 7. Validate Nonce
    if (expectedNonce && payload.nonce !== expectedNonce) {
      return { valid: false, error: 'Nonce mismatch: possible replay or CSRF attack' };
    }

    return { valid: true, payload };
  } catch (err: any) {
    return { valid: false, error: `JWT validation exception: ${err.message}` };
  }
}

/**
 * Helper to create an RS256 signed test token for local and unit test verification
 */
export function createTestSignedIdToken(params: {
  sub: string;
  id?: number | string;
  username: string;
  name: string;
  nonce: string;
  aud?: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = {
    alg: 'RS256',
    typ: 'JWT',
    kid: 'oidc-test-1'
  };

  const payload: TelegramIdTokenPayload = {
    iss: TELEGRAM_OIDC_ISSUER,
    sub: params.sub,
    ...(params.id !== undefined ? { id: params.id } : {}),
    aud: params.aud || getTelegramOidcClientId(),
    exp: now + 3600,
    iat: now,
    nonce: params.nonce,
    name: params.name,
    preferred_username: params.username,
    username: params.username
  };

  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sign = crypto.createSign('SHA256');
  sign.update(`${headerB64}.${payloadB64}`);
  const signatureB64 = sign.sign(getTestKeypair().privateKey, 'base64url');

  return `${headerB64}.${payloadB64}.${signatureB64}`;
}
