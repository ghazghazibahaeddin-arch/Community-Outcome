import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';
import { sanitizeReturnTo } from '@/lib/services/validation';

/**
 * Telegram OIDC authorization has been removed in favor of the official Telegram Login Widget (HMAC-SHA256).
 * Redirect interactive browser traffic back to the platform Login Widget and reject programmatic OIDC calls cleanly.
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);
  const returnTo = sanitizeReturnTo(url.searchParams.get('returnTo'), '');

  if (url.searchParams.get('redirect') === 'false') {
    return NextResponse.json(
      {
        success: false,
        deprecated: true,
        protocol: 'Telegram Login Widget (HMAC-SHA256)',
        error: 'Telegram OIDC authorization is disabled. Use the Telegram Login Widget endpoint (/api/auth/telegram/login).',
        loginEndpoint: `${appUrl}/api/auth/telegram/login`
      },
      { status: 410 }
    );
  }

  const target = new URL(`${appUrl}/`);
  target.searchParams.set('tab', 'member');
  target.searchParams.set('auth_method', 'telegram_widget');
  if (returnTo) {
    const ticketMatch = returnTo.match(/[?&]ticket=([^&]+)/);
    if (ticketMatch?.[1]) {
      target.searchParams.set('entryTicket', decodeURIComponent(ticketMatch[1]));
      target.searchParams.set('auth_required', 'telegram');
    }
  }
  return NextResponse.redirect(target.toString());
}

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  return NextResponse.json(
    {
      success: false,
      deprecated: true,
      protocol: 'Telegram Login Widget (HMAC-SHA256)',
      error: 'Telegram OIDC authorization is disabled. POST Telegram Login Widget payload to /api/auth/telegram/login.',
      loginEndpoint: `${appUrl}/api/auth/telegram/login`
    },
    { status: 410 }
  );
}
