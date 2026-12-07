import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(_req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const botUsername = (env.TELEGRAM_BOT_USERNAME || env.TELEGRAM_BOT_NAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const hasBotToken = Boolean((env.TELEGRAM_BOT_TOKEN || '').trim());
  const domain = new URL(verifiedAppUrl).host;

  return NextResponse.json({
    success: true,
    authMode: 'telegram_widget',
    protocol: 'Telegram Login Widget (HMAC-SHA256)',
    widgetUrl: 'https://telegram.org/js/telegram-widget.js?22',
    botUsername,
    hasBotToken,
    isConfigured: hasBotToken && Boolean(botUsername),
    domain,
    appUrl: verifiedAppUrl,
    callbackUrl: `${verifiedAppUrl}/api/auth/telegram/login`,
    loginEndpoint: `${verifiedAppUrl}/api/auth/telegram/login`,
    endpoints: {
      config: `${verifiedAppUrl}/api/auth/telegram/config`,
      login: `${verifiedAppUrl}/api/auth/telegram/login`,
      entry: `${verifiedAppUrl}/api/auth/telegram/entry`
    },
    botFatherInstructions: [
      `1. Open Telegram and message @BotFather.`,
      `2. Run /setdomain for @${botUsername}.`,
      `3. Set the allowed domain to: ${domain}`,
      `4. Users authenticate via the official Telegram Login Widget (telegram-widget.js?22) and verify via HMAC-SHA256 on POST /api/auth/telegram/login.`
    ]
  });
}
