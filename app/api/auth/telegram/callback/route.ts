import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

// Legacy redirect-based OIDC callback is retired.
// Telegram Login Widget payloads (id, auth_date, hash) verify directly via HMAC-SHA256 at /api/auth/telegram/login.
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  if (url.searchParams.get('id') && url.searchParams.get('hash')) {
    return NextResponse.redirect(`${appUrl}/api/auth/telegram/login${url.search}`);
  }

  if (url.searchParams.get('code')) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Legacy Telegram OIDC code callback is disabled. Authenticate via Telegram Login Widget HMAC-SHA256 at /api/auth/telegram/login.',
        loginEndpoint: `${appUrl}/api/auth/telegram/login`
      },
      { status: 410 }
    );
  }

  return NextResponse.redirect(`${appUrl}/?tab=member&auth_method=telegram_widget`);
}

export async function POST(_req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  return NextResponse.json(
    {
      success: false,
      error:
        'Legacy Telegram OIDC code callback is retired. Use Telegram Login Widget HMAC-SHA256 at POST /api/auth/telegram/login.',
      loginEndpoint: `${appUrl}/api/auth/telegram/login`
    },
    { status: 410 }
  );
}
