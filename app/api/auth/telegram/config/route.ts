import { NextRequest, NextResponse } from 'next/server';
import { getTelegramRedirectUri, getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getTelegramOidcClientId } from '@/lib/services/telegramOidc';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const botUsername = (env.TELEGRAM_BOT_USERNAME || env.TELEGRAM_BOT_NAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const clientId = getTelegramOidcClientId(env);
  const redirectUri = getTelegramRedirectUri(env);
  const hasBotToken = Boolean((env.TELEGRAM_BOT_TOKEN || '').trim());
  const hasOidcClient = Boolean(clientId);
  const domain = new URL(verifiedAppUrl).host;

  return NextResponse.json({
    success: true,
    authMode: 'oidc',
    protocol: 'Telegram OpenID Connect (PKCE S256 + JWKS)',
    botUsername,
    clientId,
    redirectUri,
    isConfigured: hasOidcClient || hasBotToken,
    widgetFallbackAvailable: hasBotToken,
    domain,
    appUrl: verifiedAppUrl,
    authorizeEndpoint: `${verifiedAppUrl}/api/auth/telegram/authorize`,
    callbackEndpoint: redirectUri,
    loginEndpoint: `${verifiedAppUrl}/api/auth/telegram/login`,
    endpoints: {
      authorize: `${verifiedAppUrl}/api/auth/telegram/authorize`,
      callback: redirectUri,
      login: `${verifiedAppUrl}/api/auth/telegram/login`,
      entry: `${verifiedAppUrl}/api/auth/telegram/entry`
    },
    botFatherInstructions: [
      `1. Open Telegram and search for @BotFather.`,
      `2. Configure Bot Settings -> Web Login for @${botUsername} (Client ID: ${clientId}).`,
      `3. Register the exact OIDC Allowed URL / Redirect URI:`,
      `   ${redirectUri}`,
      `4. Users authenticate via official Telegram OIDC (PKCE S256 + JWKS ID Token verification).`
    ]
  });
}
