import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isHttpsRequest } from '@/lib/services/auth';
import {
  getVerifiedAppUrl,
  signCookiePayload,
  TELEGRAM_LOGIN_NONCE_COOKIE_NAME
} from '@/lib/services/securityConfig';
import { getTelegramOidcClientId } from '@/lib/services/telegramOidc';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const botUsername = (env.TELEGRAM_BOT_USERNAME || env.TELEGRAM_BOT_NAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const clientId = getTelegramOidcClientId(env);
  const hasBotToken = Boolean((env.TELEGRAM_BOT_TOKEN || '').trim());
  const domain = new URL(verifiedAppUrl).host;

  // Issue a fresh cryptographic nonce bound to a signed HttpOnly cookie so Telegram.Login.auth()
  // can fire synchronously on button click without popup blockers while preventing ID-token replay.
  const nonce = crypto.randomBytes(24).toString('hex');
  const signedNonceCookie = signCookiePayload({ nonce, createdAt: Date.now() }, env);

  const res = NextResponse.json({
    success: true,
    authMode: 'telegram_login',
    protocol: 'Telegram Login SDK (telegram-login.js + JWKS ID Token)',
    sdkUrl: 'https://telegram.org/js/telegram-login.js',
    botUsername,
    clientId,
    nonce,
    isConfigured: Boolean(clientId) || hasBotToken,
    widgetFallbackAvailable: hasBotToken,
    domain,
    appUrl: verifiedAppUrl,
    loginEndpoint: `${verifiedAppUrl}/api/auth/telegram/login`,
    endpoints: {
      config: `${verifiedAppUrl}/api/auth/telegram/config`,
      login: `${verifiedAppUrl}/api/auth/telegram/login`,
      entry: `${verifiedAppUrl}/api/auth/telegram/entry`
    },
    botFatherInstructions: [
      `1. Open Telegram and search for @BotFather.`,
      `2. Configure Bot Settings -> Login Widget / Web Login for @${botUsername} (Client ID: ${clientId}).`,
      `3. Add your website origin to Allowed URLs:`,
      `   ${verifiedAppUrl}`,
      `4. Users sign in via the official https://telegram.org/js/telegram-login.js popup flow and verify via POST /api/auth/telegram/login.`
    ]
  });

  res.cookies.set({
    name: TELEGRAM_LOGIN_NONCE_COOKIE_NAME,
    value: signedNonceCookie,
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 3600
  });

  return res;
}
