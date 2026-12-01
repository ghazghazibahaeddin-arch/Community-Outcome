import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const verifiedAppUrl = getVerifiedAppUrl(env);
  const botUsername = (env.TELEGRAM_BOT_USERNAME || env.TELEGRAM_BOT_NAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const hasToken = Boolean((env.TELEGRAM_BOT_TOKEN || '').trim());
  const domain = new URL(verifiedAppUrl).host;

  return NextResponse.json({
    success: true,
    protocol: 'Telegram Login Widget (HMAC-SHA256)',
    botUsername,
    isConfigured: hasToken,
    domain,
    appUrl: verifiedAppUrl,
    loginEndpoint: `${verifiedAppUrl}/api/auth/telegram/login`,
    endpoints: {
      login: `${verifiedAppUrl}/api/auth/telegram/login`,
      entry: `${verifiedAppUrl}/api/auth/telegram/entry`
    },
    botFatherInstructions: [
      `1. Open Telegram and search for @BotFather.`,
      `2. Send /setdomain and select @${botUsername}.`,
      `3. Enter this exact domain host (without https://):`,
      `   ${domain}`,
      `4. Users authenticate directly via the official Telegram Login Widget verified with HMAC-SHA256 using TELEGRAM_BOT_TOKEN.`
    ]
  });
}
