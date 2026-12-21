// Community OS — Central Security Configuration & Origin Validation Service
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { getRuntimeEnv, CloudflareEnv } from '../env';

/**
 * Strict allowlist of authorized application origins for production and development.
 * Arbitrary Host or X-Forwarded-Host headers are NEVER trusted for OAuth redirects.
 */
export const ALLOWED_APP_ORIGINS: readonly string[] = Object.freeze([
  'https://community-outcome.ghazghazibahaeddin.workers.dev',
  'https://community-os.workers.dev',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
]);

/**
 * Primary canonical application URL.
 */
export const DEFAULT_PRODUCTION_APP_URL = 'https://community-outcome.ghazghazibahaeddin.workers.dev';
export const DEFAULT_TELEGRAM_OIDC_BASE_URL = 'https://oauth.telegram.org';
export const DISCORD_OAUTH_COOKIE_NAME = 'community_os_dc_oauth_state';
export const DISCORD_DISCOVERY_COOKIE_NAME = 'cos_dc_discovery';
export const TELEGRAM_PENDING_TICKET_COOKIE_NAME = 'cos_tg_pending_ticket';
export const TELEGRAM_OIDC_STATE_COOKIE_NAME = 'community_os_tg_oidc_state';
export const TELEGRAM_LOGIN_NONCE_COOKIE_NAME = 'cos_tg_login_nonce';

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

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

function getCookieSigningKey(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  const raw =
    env.SESSION_SIGNING_SECRET ||
    env.DISCORD_CLIENT_SECRET ||
    env.TELEGRAM_OIDC_CLIENT_SECRET ||
    env.TELEGRAM_WEBHOOK_SECRET ||
    env.TELEGRAM_BOT_TOKEN ||
    'cos_ephemeral_fallback_cookie_hmac_key';
  return crypto.createHash('sha256').update(`cos_cookie_hmac:${raw}`).digest('hex');
}

export function signCookiePayload(payload: unknown, explicitEnv?: CloudflareEnv): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getCookieSigningKey(explicitEnv)).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyCookiePayload<T = any>(token: string | undefined | null, explicitEnv?: CloudflareEnv): T | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', getCookieSigningKey(explicitEnv)).update(encoded).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf-8');
    const b = Buffer.from(expected, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as T;
  } catch {
    return null;
  }
}

/**
 * Validates a given URL string against the ALLOWED_APP_ORIGINS allowlist or valid Cloudflare workers domain.
 */
export function isAllowedOrigin(urlStr: string, explicitEnv?: CloudflareEnv): boolean {
  if (!urlStr) return false;
  try {
    const parsed = new URL(urlStr);
    const origin = parsed.origin.toLowerCase();
    if (ALLOWED_APP_ORIGINS.some((allowed) => allowed.toLowerCase() === origin)) {
      return true;
    }
    const env = getRuntimeEnv(explicitEnv);
    const envAppUrl = env.APP_URL ? env.APP_URL.trim().replace(/\/$/, '') : '';
    if (envAppUrl) {
      try {
        const parsedEnvApp = new URL(envAppUrl);
        const isSafeProtocol =
          parsedEnvApp.protocol === 'https:' ||
          (parsedEnvApp.protocol === 'http:' &&
            (parsedEnvApp.hostname === 'localhost' || parsedEnvApp.hostname === '127.0.0.1'));
        if (isSafeProtocol && parsedEnvApp.origin.toLowerCase() === origin) {
          return true;
        }
      } catch {
        // ignore invalid APP_URL
      }
    }
    const extraAllowed = typeof env.ALLOWED_APP_ORIGINS === 'string' ? env.ALLOWED_APP_ORIGINS : '';
    if (extraAllowed) {
      for (const rawEntry of extraAllowed.split(',')) {
        const entry = rawEntry.trim();
        if (!entry) continue;
        try {
          if (new URL(entry).origin.toLowerCase() === origin) {
            return true;
          }
        } catch {
          // ignore malformed extra origin entry
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Retrieve the securely verified application base URL.
 * Reads directly from env.APP_URL and validates strictly against allowlist.
 * Never trusts incoming request headers.
 */
export function getVerifiedAppUrl(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  const envUrl = env.APP_URL ? env.APP_URL.trim().replace(/\/$/, '') : '';
  if (envUrl && isAllowedOrigin(envUrl, env)) {
    return envUrl;
  }

  if (env.NODE_ENV === 'development') {
    return 'http://localhost:3000';
  }

  return DEFAULT_PRODUCTION_APP_URL;
}

/**
 * Retrieve and validate the fixed Discord OAuth redirect URI.
 * If APP_URL is overridden to a non-default origin (such as localhost:3000) while DISCORD_REDIRECT_URI
 * is only the default production URL, automatically derive from verifiedAppUrl.
 */
export function getDiscordRedirectUri(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const customUri = env.DISCORD_REDIRECT_URI ? env.DISCORD_REDIRECT_URI.trim() : '';
  const defaultProdCallback = `${DEFAULT_PRODUCTION_APP_URL}/api/discord/callback`;

  if (
    customUri &&
    isAllowedOrigin(customUri, env) &&
    (customUri !== defaultProdCallback || verifiedAppUrl === DEFAULT_PRODUCTION_APP_URL)
  ) {
    return customUri;
  }
  return `${verifiedAppUrl}/api/discord/callback`;
}

/**
 * Resolve Telegram OIDC Client ID. Prefers explicit TELEGRAM_OIDC_CLIENT_ID,
 * falling back to the numeric bot ID prefix of TELEGRAM_BOT_TOKEN.
 */
export function getTelegramOidcClientId(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  const explicitClientId = (env.TELEGRAM_OIDC_CLIENT_ID || '').trim();
  if (explicitClientId) return explicitClientId;

  const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const botIdPrefix = botToken.includes(':') ? botToken.split(':')[0].trim() : '';
  return /^\d+$/.test(botIdPrefix) ? botIdPrefix : '';
}

/**
 * Resolve Telegram OIDC Client Secret for Authorization Code /token exchange.
 */
export function getTelegramOidcClientSecret(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  return (env.TELEGRAM_OIDC_CLIENT_SECRET || '').trim();
}

/**
 * Retrieve and validate the Telegram OIDC issuer base URL against trusted origins.
 */
export function getTelegramOidcBaseUrl(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  const raw = (env.TELEGRAM_OIDC_BASE_URL || '').trim().replace(/\/$/, '');
  if (!raw) return DEFAULT_TELEGRAM_OIDC_BASE_URL;

  try {
    const parsed = new URL(raw);
    const origin = parsed.origin.toLowerCase();
    if (origin === 'https://oauth.telegram.org' || origin === 'https://oauth.tg.dev') {
      return origin;
    }
    if (
      env.NODE_ENV !== 'production' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      (parsed.protocol === 'http:' || parsed.protocol === 'https:')
    ) {
      return origin;
    }
  } catch {
    // Fall back to canonical issuer
  }
  return DEFAULT_TELEGRAM_OIDC_BASE_URL;
}

/**
 * Retrieve and validate the Telegram OIDC redirect URI (/api/auth/telegram/callback).
 */
export function getTelegramRedirectUri(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const customUri = env.TELEGRAM_OIDC_REDIRECT_URI ? env.TELEGRAM_OIDC_REDIRECT_URI.trim() : '';
  const defaultProdCallback = `${DEFAULT_PRODUCTION_APP_URL}/api/auth/telegram/callback`;

  if (
    customUri &&
    isAllowedOrigin(customUri, env) &&
    (customUri !== defaultProdCallback || verifiedAppUrl === DEFAULT_PRODUCTION_APP_URL)
  ) {
    return customUri;
  }
  return `${verifiedAppUrl}/api/auth/telegram/callback`;
}

/**
 * Verify CSRF protection for state-changing requests (POST/PUT/DELETE).
 * Compares Origin or Referer header against the allowlist.
 */
export function verifyCsrfProtection(req: NextRequest, explicitEnv?: CloudflareEnv): { valid: boolean; reason?: string } {
  // Safe HTTP methods do not require CSRF origin validation
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return { valid: true };
  }

  const env = getRuntimeEnv(explicitEnv);
  const originHeader = req.headers.get('origin');
  const refererHeader = req.headers.get('referer');
  let checkOrigin: string | null = originHeader;
  if (!checkOrigin && refererHeader) {
    try {
      checkOrigin = new URL(refererHeader).origin;
    } catch {
      return { valid: false, reason: 'Malformed Referer header on state-changing request' };
    }
  }

  if (!checkOrigin) {
    // If neither Origin nor Referer provided, allow only if internal or dev, but enforce in production
    if (env.NODE_ENV === 'production') {
      return { valid: false, reason: 'Missing Origin or Referer header on state-changing request' };
    }
    return { valid: true };
  }

  if (!isAllowedOrigin(checkOrigin, env)) {
    return { valid: false, reason: `Untrusted request origin: ${checkOrigin}` };
  }

  return { valid: true };
}
