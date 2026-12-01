import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

/**
 * Legacy OIDC callback endpoint.
 * Telegram Login Widget callbacks are handled directly by /api/auth/telegram/login (POST & GET).
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  // If Telegram Widget accidentally pointed to /callback with id & hash query params, forward query directly to /api/auth/telegram/login
  if (url.searchParams.get('id') && url.searchParams.get('hash')) {
    return NextResponse.redirect(`${appUrl}/api/auth/telegram/login${url.search}`);
  }

  return NextResponse.redirect(`${appUrl}/?tab=member&auth_method=telegram_widget`);
}

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  return NextResponse.json(
    {
      success: false,
      deprecated: true,
      error: 'Use /api/auth/telegram/login for Telegram Login Widget verification.',
      loginEndpoint: `${appUrl}/api/auth/telegram/login`
    },
    { status: 410 }
  );
}
