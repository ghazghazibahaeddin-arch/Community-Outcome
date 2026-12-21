import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { clearSessionCookie, destroySessionAsync, SESSION_COOKIE_NAME } from '@/lib/services/auth';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const authHeader = req.headers.get('authorization');
    const headerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const token = cookieToken || headerToken;

    if (token) {
      await destroySessionAsync(token, env);
      await persistDatabaseNow(env, { scope: 'auth' });
    }

    const res = NextResponse.json({ success: true, message: 'Logged out successfully' });
    clearSessionCookie(res, { req });
    return res;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
