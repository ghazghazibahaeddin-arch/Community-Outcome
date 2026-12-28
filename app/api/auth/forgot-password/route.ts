import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { requestPasswordReset } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const clientIp = getClientIp(req);
    const rl = await checkRateLimitAsync({ key: `auth_forgot:${clientIp}`, limit: 10, windowMs: 60_000 }, env);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many password reset requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const parsedBody = await safeParseJsonBody<{ email?: string }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { email } = parsedBody.data;

    if (!email || typeof email !== 'string') {
      return NextResponse.json({ success: false, error: 'Email address is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const appUrl = getVerifiedAppUrl(env);
    const result = await requestPasswordReset(email, appUrl, env);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to persist password reset request.' },
        { status: 503 }
      );
    }

    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
