import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

// Legacy redirect-based OIDC callback is retired in favor of https://telegram.org/js/telegram-login.js
// which posts { id_token } directly to POST /api/auth/telegram/login.
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  if (url.searchParams.get('id') && url.searchParams.get('hash')) {
    return NextResponse.redirect(`${appUrl}/api/auth/telegram/login${url.search}`);
  }

  return NextResponse.redirect(`${appUrl}/?tab=member&auth_method=telegram_login`);
}

export async function POST(_req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  return NextResponse.json(
    {
      success: false,
      error:
        'Legacy OIDC code callback is retired. Use Telegram.Login.auth() from https://telegram.org/js/telegram-login.js and submit { id_token } to POST /api/auth/telegram/login.',
      loginEndpoint: `${appUrl}/api/auth/telegram/login`
    },
    { status: 410 }
  );
}
