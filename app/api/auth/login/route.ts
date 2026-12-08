import { NextRequest, NextResponse } from 'next/server';
import { authenticateUser, createSession, setSessionCookie } from '@/lib/services/auth';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const clientIp = getClientIp(req);
    const rl = await checkRateLimitAsync({ key: `auth_login:${clientIp}`, limit: 20, windowMs: 60_000 }, env);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const parsedBody = await safeParseJsonBody<{ email?: string; password?: string }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { email, password } = parsedBody.data;

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: 'Email and password are required' },
        { status: 400 }
      );
    }

    const authResult = authenticateUser({ email, password });
    if (!authResult.success || !authResult.user) {
      return NextResponse.json(
        { success: false, error: authResult.error || 'Invalid credentials' },
        { status: 401 }
      );
    }

    const userAgent = req.headers.get('user-agent') || undefined;
    const session = createSession(authResult.user.id, userAgent, clientIp, {
      provider: 'email',
      externalUserId: authResult.user.email,
      env
    });
    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Unable to persist session to production database.' },
        { status: 503 }
      );
    }

    const res = NextResponse.json({
      success: true,
      user: authResult.user,
      sessionToken: session.rawToken
    });

    setSessionCookie(res, session.rawToken, { req, expiresAt: session.expiresAt });

    return res;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
