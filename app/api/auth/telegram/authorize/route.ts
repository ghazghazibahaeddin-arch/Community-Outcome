import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isHttpsRequest } from '@/lib/services/auth';
import {
  generatePkcePair,
  getTelegramOidcBaseUrl,
  getTelegramOidcClientId,
  getTelegramOidcClientSecret,
  getTelegramRedirectUri,
  getVerifiedAppUrl,
  signCookiePayload,
  TELEGRAM_OIDC_STATE_COOKIE_NAME
} from '@/lib/services/securityConfig';
import { sanitizeReturnTo } from '@/lib/services/validation';
import { CloudflareEnv, resolveRuntimeEnvAsync } from '@/lib/env';

function buildOidcAuthorizeResponse(req: NextRequest, env: CloudflareEnv, options: { preferJson: boolean }) {
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);
  const clientId = getTelegramOidcClientId(env);
  const clientSecret = getTelegramOidcClientSecret(env);

  if (!clientId || !clientSecret) {
    const errorMessage = !clientId
      ? 'Telegram OIDC client ID is not configured on the server.'
      : 'TELEGRAM_OIDC_CLIENT_SECRET is required for redirect-based OIDC Authorization Code login.';
    if (options.preferJson) {
      return NextResponse.json(
        {
          success: false,
          error: errorMessage,
          sdkUrl: 'https://telegram.org/js/telegram-login.js',
          configEndpoint: `${appUrl}/api/auth/telegram/config`
        },
        { status: 503 }
      );
    }
    return NextResponse.redirect(`${appUrl}/?tab=member&auth_error=${encodeURIComponent(errorMessage)}`);
  }

  const intent: 'owner' | 'member' = url.searchParams.get('intent') === 'owner' ? 'owner' : 'member';
  const entryTicket = (url.searchParams.get('entryTicket') || url.searchParams.get('ticket') || '').trim() || undefined;
  const inviteCode = (url.searchParams.get('invite') || '').trim() || undefined;
  const rawReturnTo = url.searchParams.get('returnTo');
  const safeReturnTo = rawReturnTo ? sanitizeReturnTo(rawReturnTo, '') || undefined : undefined;

  const oidcBase = getTelegramOidcBaseUrl(env);
  const redirectUri = getTelegramRedirectUri(env);
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const pkce = generatePkcePair();

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid profile',
    state,
    nonce,
    code_challenge: pkce.codeChallenge,
    code_challenge_method: pkce.codeChallengeMethod
  });

  const authUrl = `${oidcBase}/auth?${authParams.toString()}`;
  const signedState = signCookiePayload(
    {
      state,
      nonce,
      codeVerifier: pkce.codeVerifier,
      intent,
      returnTo: safeReturnTo,
      entryTicket,
      inviteCode,
      createdAt: Date.now()
    },
    env
  );

  const res = options.preferJson
    ? NextResponse.json(
        {
          success: true,
          protocol: 'Telegram OIDC PKCE S256',
          clientId,
          redirectUri,
          state,
          authUrl
        },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    : NextResponse.redirect(authUrl);

  res.cookies.set({
    name: TELEGRAM_OIDC_STATE_COOKIE_NAME,
    value: signedState,
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 600
  });

  return res;
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const url = new URL(req.url);
  const preferJson =
    url.searchParams.get('redirect') === 'false' || url.searchParams.get('format') === 'json';
  return buildOidcAuthorizeResponse(req, env, { preferJson });
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  return buildOidcAuthorizeResponse(req, env, { preferJson: true });
}
