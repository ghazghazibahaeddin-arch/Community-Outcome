import { NextRequest, NextResponse } from 'next/server';
import { registerUser, createSession, setSessionCookie } from '@/lib/services/auth';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const clientIp = getClientIp(req);
    const rl = await checkRateLimitAsync({ key: `auth_signup:${clientIp}`, limit: 15, windowMs: 60_000 }, env);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const parsedBody = await safeParseJsonBody<{ email?: string; password?: string; name?: string; bio?: string }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { email, password, name, bio } = parsedBody.data;

    if (!email || !password || !name) {
      return NextResponse.json(
        { success: false, error: 'Email, password, and name are required' },
        { status: 400 }
      );
    }

    const regResult = registerUser({ email, password, name, bio });
    if (!regResult.success || !regResult.user) {
      return NextResponse.json(
        { success: false, error: regResult.error || 'Registration failed' },
        { status: 400 }
      );
    }

    // Auto-create session on successful registration
    const userAgent = req.headers.get('user-agent') || undefined;
    const session = createSession(regResult.user.id, userAgent, clientIp, {
      provider: 'email',
      externalUserId: regResult.user.email,
      env
    });
    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Unable to persist registration to production database.' },
        { status: 503 }
      );
    }

    const res = NextResponse.json(
      {
        success: true,
        user: regResult.user,
        sessionToken: session.rawToken
      },
      { status: 201 }
    );

    setSessionCookie(res, session.rawToken, { req, expiresAt: session.expiresAt });

    return res;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
