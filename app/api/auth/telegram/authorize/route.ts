import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

// Legacy redirect-based OIDC authorization endpoint (/api/auth/telegram/authorize) is permanently retired.
// Telegram sign-in runs exclusively via Telegram Login Widget (https://telegram.org/js/telegram-widget.js?22) + HMAC-SHA256.
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);
  const nextParams = new URLSearchParams({
    tab: url.searchParams.get('intent') === 'owner' ? 'owner' : 'member',
    auth_method: 'telegram_widget'
  });

  const entryTicket = url.searchParams.get('entryTicket') || url.searchParams.get('ticket');
  const invite = url.searchParams.get('invite');
  const returnTo = url.searchParams.get('returnTo');
  if (entryTicket) nextParams.set('entryTicket', entryTicket);
  if (invite) nextParams.set('invite', invite);
  if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')) {
    nextParams.set('returnTo', returnTo);
  }

  return NextResponse.redirect(`${appUrl}/?${nextParams.toString()}`);
}

export async function POST(_req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  return NextResponse.json(
    {
      success: false,
      error:
        'Telegram OIDC authorization (/api/auth/telegram/authorize) is retired. Use Telegram Login Widget (https://telegram.org/js/telegram-widget.js?22) with HMAC-SHA256 verification at POST /api/auth/telegram/login.',
      widgetUrl: 'https://telegram.org/js/telegram-widget.js?22',
      configEndpoint: `${appUrl}/api/auth/telegram/config`,
      loginEndpoint: `${appUrl}/api/auth/telegram/login`
    },
    { status: 410 }
  );
}
