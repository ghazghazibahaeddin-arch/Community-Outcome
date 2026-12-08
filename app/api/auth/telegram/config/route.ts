import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isHttpsRequest } from '@/lib/services/auth';
import {
  getTelegramOidcBaseUrl,
  getTelegramOidcClientId,
  getTelegramOidcClientSecret,
  getTelegramRedirectUri,
  getVerifiedAppUrl,
  signCookiePayload,
  TELEGRAM_LOGIN_NONCE_COOKIE_NAME
} from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const oidcBase = getTelegramOidcBaseUrl(env);
  const botUsername = (env.TELEGRAM_BOT_USERNAME || env.TELEGRAM_BOT_NAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const clientId = getTelegramOidcClientId(env);
  const hasBotToken = Boolean((env.TELEGRAM_BOT_TOKEN || '').trim());
  const hasOidcClientSecret = Boolean(getTelegramOidcClientSecret(env));
  const redirectUri = getTelegramRedirectUri(env);
  const domain = new URL(verifiedAppUrl).host;

  // Issue a single-use cryptographic OIDC nonce bound to a signed HttpOnly cookie
  const nonce = crypto.randomBytes(24).toString('hex');
  const signedNonce = signCookiePayload({ nonce, iat: Date.now() }, env);

  const res = NextResponse.json(
    {
      success: true,
      authMode: 'telegram_oidc',
      protocol: 'Telegram OpenID Connect (OIDC / telegram-login.js)',
      sdkUrl: 'https://telegram.org/js/telegram-login.js',
      oidcIssuer: oidcBase,
      authorizationEndpoint: `${oidcBase}/auth`,
      tokenEndpoint: `${oidcBase}/token`,
      jwksUri: `${oidcBase}/.well-known/jwks.json`,
      botUsername,
      clientId,
      nonce,
      hasBotToken,
      hasOidcClientId: Boolean(clientId),
      hasOidcClientSecret,
      supportsRedirectCodeFlow: Boolean(clientId && hasOidcClientSecret),
      isConfigured: Boolean(clientId && botUsername),
      domain,
      allowedOrigin: verifiedAppUrl,
      appUrl: verifiedAppUrl,
      redirectUri,
      callbackUrl: redirectUri,
      authorizeEndpoint: `${verifiedAppUrl}/api/auth/telegram/authorize`,
      loginEndpoint: `${verifiedAppUrl}/api/auth/telegram/login`,
      endpoints: {
        config: `${verifiedAppUrl}/api/auth/telegram/config`,
        authorize: `${verifiedAppUrl}/api/auth/telegram/authorize`,
        callback: `${verifiedAppUrl}/api/auth/telegram/callback`,
        login: `${verifiedAppUrl}/api/auth/telegram/login`,
        entry: `${verifiedAppUrl}/api/auth/telegram/entry`
      },
      botFatherInstructions: [
        `1. Open Telegram and message @BotFather -> /mybots -> @${botUsername}.`,
        `2. Open Bot Settings -> Web Login (OpenID Connect) -> Manage Allowed URLs.`,
        `3. Add Allowed Web Origin: ${verifiedAppUrl}`,
        `4. Add Allowed Redirect URI: ${redirectUri}`,
        `5. Ensure TELEGRAM_OIDC_CLIENT_ID (or numeric TELEGRAM_BOT_TOKEN) is set on the server; add TELEGRAM_OIDC_CLIENT_SECRET for full-page PKCE /authorize redirect fallback.`
      ]
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  res.cookies.set({
    name: TELEGRAM_LOGIN_NONCE_COOKIE_NAME,
    value: signedNonce,
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 600
  });

  return res;
}
