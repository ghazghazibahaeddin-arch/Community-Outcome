// Community OS — Telegram OpenID Connect (OIDC) Discovery, JWKS Verification & PKCE Token Exchange
import crypto from 'crypto';
import { CloudflareEnv } from '@/lib/env';
import {
  getTelegramOidcBaseUrl,
  getTelegramOidcClientId,
  getTelegramOidcClientSecret
} from '@/lib/services/securityConfig';

export interface TelegramOidcJwk {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  crv?: string;
  n?: string;
  e?: string;
  x?: string;
  y?: string;
  key_ops?: string[];
  ext?: boolean;
}

interface CachedJwksEntry {
  keys: TelegramOidcJwk[];
  fetchedAt: number;
}

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const jwksCache = new Map<string, CachedJwksEntry>();

const SUPPORTED_OIDC_ALGS = new Set(['RS256', 'ES256', 'EdDSA', 'ES256K']);

export interface VerifiedTelegramOidcIdentity {
  telegramId: string;
  sub: string;
  username?: string;
  displayName: string;
  photoUrl?: string;
  phoneNumber?: string;
  claims: Record<string, unknown>;
}

export type TelegramOidcVerifyResult =
  | { ok: true; identity: VerifiedTelegramOidcIdentity }
  | { ok: false; status: number; error: string };

export type TelegramOidcCodeExchangeResult =
  | {
      ok: true;
      idToken: string;
      accessToken?: string;
      tokenType?: string;
      expiresIn?: number;
    }
  | { ok: false; status: number; error: string };

function decodeBase64UrlToBuffer(input: string): Buffer {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (clean.length % 4)) % 4;
  return Buffer.from(clean + '='.repeat(padLen), 'base64');
}

function decodeBase64UrlJson<T = Record<string, unknown>>(input: string): T | null {
  try {
    const raw = decodeBase64UrlToBuffer(input).toString('utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function toExactArrayBuffer(buf: Buffer): ArrayBuffer {
  const ab = new ArrayBuffer(buf.length);
  new Uint8Array(ab).set(buf);
  return ab;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTelegramJwks(
  oidcBase: string,
  options: { forceRefresh?: boolean } = {}
): Promise<TelegramOidcJwk[]> {
  const normalizedBase = oidcBase.trim().replace(/\/$/, '');
  const now = Date.now();
  const cached = jwksCache.get(normalizedBase);
  if (!options.forceRefresh && cached && now - cached.fetchedAt < JWKS_CACHE_TTL_MS && cached.keys.length > 0) {
    return cached.keys;
  }

  const jwksUrl = `${normalizedBase}/.well-known/jwks.json`;
  const res = await fetchWithTimeout(jwksUrl, {
    headers: { Accept: 'application/json' },
    cache: 'no-store'
  });

  if (!res.ok) {
    if (cached && cached.keys.length > 0) {
      return cached.keys;
    }
    throw new Error(`Failed to fetch Telegram OIDC JWKS (${res.status}) from ${jwksUrl}`);
  }

  const json = (await res.json().catch(() => null)) as { keys?: unknown } | null;
  const keys = Array.isArray(json?.keys)
    ? json.keys.filter((k): k is TelegramOidcJwk => Boolean(k && typeof k === 'object' && typeof (k as any).kty === 'string'))
    : [];

  if (keys.length === 0) {
    if (cached && cached.keys.length > 0) {
      return cached.keys;
    }
    throw new Error('Telegram OIDC JWKS endpoint returned zero valid public keys');
  }

  jwksCache.set(normalizedBase, { keys, fetchedAt: now });
  return keys;
}

function matchesJwkAlgorithm(jwk: TelegramOidcJwk, alg: string, kid?: string): boolean {
  if (kid && jwk.kid && jwk.kid !== kid) return false;
  if (jwk.alg && jwk.alg !== alg) return false;
  if (alg === 'RS256') return jwk.kty === 'RSA';
  if (alg === 'ES256') return jwk.kty === 'EC' && (!jwk.crv || jwk.crv === 'P-256');
  if (alg === 'ES256K') return jwk.kty === 'EC' && jwk.crv === 'secp256k1';
  if (alg === 'EdDSA') return jwk.kty === 'OKP' && (!jwk.crv || jwk.crv === 'Ed25519');
  return false;
}

async function verifyJwtSignatureWithJwk(
  alg: string,
  jwk: TelegramOidcJwk,
  signingInput: string,
  signatureBytes: Buffer
): Promise<boolean> {
  const signingDataBuf = Buffer.from(signingInput, 'utf-8');
  const subtle = typeof globalThis !== 'undefined' && globalThis.crypto ? globalThis.crypto.subtle : undefined;

  if (subtle) {
    try {
      const importJwk: JsonWebKey = {
        kty: jwk.kty,
        ext: true,
        ...(jwk.crv ? { crv: jwk.crv } : {}),
        ...(jwk.n ? { n: jwk.n } : {}),
        ...(jwk.e ? { e: jwk.e } : {}),
        ...(jwk.x ? { x: jwk.x } : {}),
        ...(jwk.y ? { y: jwk.y } : {})
      };

      if (alg === 'RS256') {
        const key = await subtle.importKey(
          'jwk',
          importJwk,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        return await subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          toExactArrayBuffer(signatureBytes),
          toExactArrayBuffer(signingDataBuf)
        );
      }

      if (alg === 'ES256') {
        const key = await subtle.importKey(
          'jwk',
          importJwk,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify']
        );
        return await subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          toExactArrayBuffer(signatureBytes),
          toExactArrayBuffer(signingDataBuf)
        );
      }

      if (alg === 'EdDSA') {
        const key = await subtle.importKey('jwk', importJwk, { name: 'Ed25519' }, false, ['verify']);
        return await subtle.verify(
          'Ed25519',
          key,
          toExactArrayBuffer(signatureBytes),
          toExactArrayBuffer(signingDataBuf)
        );
      }
    } catch {
      // Fall back to Node.js crypto verifier when Web Crypto does not support a specific curve/alg (e.g., ES256K or older runtime Ed25519)
    }
  }

  try {
    const publicKey = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
    if (alg === 'RS256') {
      return crypto.verify('RSA-SHA256', signingDataBuf, publicKey, signatureBytes);
    }
    if (alg === 'ES256' || alg === 'ES256K') {
      return crypto.verify(
        'sha256',
        signingDataBuf,
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        signatureBytes
      );
    }
    if (alg === 'EdDSA') {
      return crypto.verify(null, signingDataBuf, publicKey, signatureBytes);
    }
  } catch {
    return false;
  }

  return false;
}

export async function verifyTelegramOidcIdToken(params: {
  idToken: string;
  expectedNonce?: string;
  explicitEnv?: CloudflareEnv;
  requireNonce?: boolean;
}): Promise<TelegramOidcVerifyResult> {
  const { idToken, expectedNonce, explicitEnv, requireNonce = true } = params;
  const rawToken = typeof idToken === 'string' ? idToken.trim() : '';
  const parts = rawToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return { ok: false, status: 400, error: 'Malformed Telegram OIDC id_token JWT.' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown; typ?: unknown }>(headerB64);
  const payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  if (!header || !payload) {
    return { ok: false, status: 400, error: 'Unable to decode Telegram OIDC id_token header or claims.' };
  }

  const alg = typeof header.alg === 'string' ? header.alg.trim() : '';
  const kid = typeof header.kid === 'string' ? header.kid.trim() : undefined;
  if (!alg || alg.toLowerCase() === 'none' || !SUPPORTED_OIDC_ALGS.has(alg)) {
    return {
      ok: false,
      status: 401,
      error: `Unsupported Telegram OIDC id_token signing algorithm: ${alg || 'missing'}.`
    };
  }

  const clientId = getTelegramOidcClientId(explicitEnv);
  if (!clientId) {
    return {
      ok: false,
      status: 503,
      error: 'Telegram OIDC client ID is not configured (set TELEGRAM_OIDC_CLIENT_ID or TELEGRAM_BOT_TOKEN).'
    };
  }

  const oidcBase = getTelegramOidcBaseUrl(explicitEnv);

  let jwks: TelegramOidcJwk[];
  try {
    jwks = await fetchTelegramJwks(oidcBase);
  } catch (err: unknown) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Unable to fetch Telegram OIDC JWKS.'
    };
  }

  let candidateKeys = jwks.filter((k) => matchesJwkAlgorithm(k, alg, kid));
  if (candidateKeys.length === 0) {
    try {
      jwks = await fetchTelegramJwks(oidcBase, { forceRefresh: true });
      candidateKeys = jwks.filter((k) => matchesJwkAlgorithm(k, alg, kid));
    } catch (err: unknown) {
      return {
        ok: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Unable to refresh Telegram OIDC JWKS.'
      };
    }
  }

  if (candidateKeys.length === 0) {
    return {
      ok: false,
      status: 401,
      error: `No matching Telegram OIDC public key found for alg=${alg}${kid ? ` kid=${kid}` : ''}.`
    };
  }

  const signatureBytes = decodeBase64UrlToBuffer(sigB64);
  const signingInput = `${headerB64}.${payloadB64}`;
  let signatureValid = false;
  for (const key of candidateKeys) {
    if (await verifyJwtSignatureWithJwk(alg, key, signingInput, signatureBytes)) {
      signatureValid = true;
      break;
    }
  }

  if (!signatureValid) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid Telegram OIDC id_token cryptographic signature.'
    };
  }

  // Validate issuer
  const iss = typeof payload.iss === 'string' ? payload.iss.trim().replace(/\/$/, '') : '';
  if (!iss || (iss !== oidcBase && iss !== 'https://oauth.telegram.org')) {
    return {
      ok: false,
      status: 401,
      error: `Untrusted Telegram OIDC issuer: ${iss || 'missing'}.`
    };
  }

  // Validate audience (accept string or numeric client_id claim)
  const audClaim = payload.aud;
  const audMatches = Array.isArray(audClaim)
    ? audClaim.some((v) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() === clientId)
    : (typeof audClaim === 'string' || typeof audClaim === 'number') && String(audClaim).trim() === clientId;
  if (!audMatches) {
    return {
      ok: false,
      status: 401,
      error: 'Telegram OIDC id_token audience does not match this application client_id.'
    };
  }

  // Validate expiration and issued-at
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : Number(payload.exp);
  if (!Number.isFinite(exp) || exp + 30 < nowSec) {
    return {
      ok: false,
      status: 401,
      error: 'Telegram OIDC id_token has expired. Please sign in again.'
    };
  }

  if (payload.iat !== undefined) {
    const iat = typeof payload.iat === 'number' ? payload.iat : Number(payload.iat);
    if (!Number.isFinite(iat) || iat - nowSec > 300) {
      return {
        ok: false,
        status: 401,
        error: 'Telegram OIDC id_token issued-at timestamp is invalid.'
      };
    }
  }

  // Validate anti-replay nonce
  if (requireNonce) {
    const cleanExpectedNonce = (expectedNonce || '').trim();
    const tokenNonce = typeof payload.nonce === 'string' ? payload.nonce.trim() : '';
    if (!cleanExpectedNonce || !tokenNonce || !timingSafeStringEqual(cleanExpectedNonce, tokenNonce)) {
      return {
        ok: false,
        status: 401,
        error: 'Telegram OIDC nonce mismatch or expired login challenge. Please retry sign-in.'
      };
    }
  }

  // Resolve numeric Telegram User ID (prefer explicit numeric `id` claim, else numeric `sub`)
  const rawNumericId =
    payload.id !== undefined && payload.id !== null ? String(payload.id).trim() : '';
  const rawSub =
    payload.sub !== undefined && payload.sub !== null ? String(payload.sub).trim() : '';

  const telegramId =
    /^\d+$/.test(rawNumericId) && Number(rawNumericId) > 0
      ? rawNumericId
      : /^\d+$/.test(rawSub) && Number(rawSub) > 0
        ? rawSub
        : '';

  if (!telegramId) {
    return {
      ok: false,
      status: 400,
      error: 'Telegram OIDC id_token is missing a valid numeric Telegram user identifier (id/sub).'
    };
  }

  const rawUsername =
    typeof payload.preferred_username === 'string'
      ? payload.preferred_username
      : typeof payload.username === 'string'
        ? payload.username
        : '';
  const username = rawUsername.replace(/^@/, '').trim() || undefined;

  const combinedGivenFamily = [payload.given_name, payload.family_name]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .trim();

  const displayName =
    (typeof payload.name === 'string' && payload.name.trim()) ||
    combinedGivenFamily ||
    username ||
    `tg_${telegramId}`;

  const photoUrl =
    typeof payload.picture === 'string' && /^https:\/\//i.test(payload.picture.trim())
      ? payload.picture.trim()
      : undefined;

  const phoneNumber =
    typeof payload.phone_number === 'string' && payload.phone_number.trim()
      ? payload.phone_number.trim()
      : undefined;

  return {
    ok: true,
    identity: {
      telegramId,
      sub: rawSub || telegramId,
      username,
      displayName,
      photoUrl,
      phoneNumber,
      claims: payload
    }
  };
}

export async function exchangeTelegramOidcCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  explicitEnv?: CloudflareEnv;
}): Promise<TelegramOidcCodeExchangeResult> {
  const { code, codeVerifier, redirectUri, explicitEnv } = params;
  const clientId = getTelegramOidcClientId(explicitEnv);
  const clientSecret = getTelegramOidcClientSecret(explicitEnv);

  if (!clientId) {
    return {
      ok: false,
      status: 503,
      error: 'Telegram OIDC client ID is not configured (TELEGRAM_OIDC_CLIENT_ID or TELEGRAM_BOT_TOKEN).'
    };
  }
  if (!clientSecret) {
    return {
      ok: false,
      status: 503,
      error:
        'TELEGRAM_OIDC_CLIENT_SECRET is not configured for Authorization Code exchange. Configure it in @BotFather Web Login settings or use telegram-login.js OIDC sign-in.'
    };
  }

  const oidcBase = getTelegramOidcBaseUrl(explicitEnv);
  const tokenUrl = `${oidcBase}/token`;
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: code.trim(),
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
    code_verifier: codeVerifier
  });

  try {
    const res = await fetchWithTimeout(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: form.toString()
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        (typeof data.error_description === 'string' && data.error_description) ||
        (typeof data.error === 'string' && data.error) ||
        `Telegram OIDC token endpoint returned HTTP ${res.status}`;
      return { ok: false, status: res.status >= 400 && res.status < 500 ? 401 : 502, error: msg };
    }

    const idToken = typeof data.id_token === 'string' ? data.id_token.trim() : '';
    if (!idToken) {
      return {
        ok: false,
        status: 502,
        error: 'Telegram OIDC token response did not include an id_token.'
      };
    }

    return {
      ok: true,
      idToken,
      accessToken: typeof data.access_token === 'string' ? data.access_token : undefined,
      tokenType: typeof data.token_type === 'string' ? data.token_type : undefined,
      expiresIn: typeof data.expires_in === 'number' ? data.expires_in : undefined
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Network error calling Telegram OIDC token endpoint.'
    };
  }
}
