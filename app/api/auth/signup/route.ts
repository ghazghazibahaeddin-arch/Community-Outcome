import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { registerUser, createSession, setSessionCookie } from '@/lib/services/auth';
import { dbOperations, ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { CURRENT_PRIVACY_POLICY_VERSION, CURRENT_TERMS_VERSION } from '@/lib/constants/legal';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';
import { recordRoomReferralSignup } from '@/lib/services/growthEngineService';
import { attributeReferralSignup } from '@/lib/services/personalEconomyService';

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

    const parsedBody = await safeParseJsonBody<{
      email?: string;
      password?: string;
      name?: string;
      bio?: string;
      acceptedPolicies?: boolean;
      roomId?: string;
      ref?: string;
    }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { email, password, name, bio, acceptedPolicies, roomId, ref } = parsedBody.data;
    const hasRoomAttribution = Boolean(
      (typeof roomId === 'string' && roomId.trim().length > 0) ||
      (typeof ref === 'string' && ref.trim().length > 0)
    );
    await ensureDatabaseHydrated(env, hasRoomAttribution ? undefined : { scope: 'auth' });

    if (acceptedPolicies === false) {
      return NextResponse.json(
        { success: false, error: 'You must agree to the Privacy Policy and Terms of Service to create an account.' },
        { status: 400 }
      );
    }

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

    if (acceptedPolicies === true) {
      dbOperations.recordPolicyConsent(regResult.user.id, {
        privacyVersion: CURRENT_PRIVACY_POLICY_VERSION,
        termsVersion: CURRENT_TERMS_VERSION,
        source: 'signup'
      });
    }

    if (roomId && typeof roomId === 'string') {
      try {
        recordRoomReferralSignup(roomId.trim(), regResult.user.id, typeof ref === 'string' ? ref.trim() : undefined);
      } catch {
        // non-fatal attribution tracking
      }
    }
    if ((typeof ref === 'string' && ref.trim()) || (typeof roomId === 'string' && roomId.trim())) {
      try {
        const ua = req.headers.get('user-agent') || '';
        const deviceSignalHash = crypto.createHash('sha256').update(`${clientIp}|${ua}`).digest('hex').slice(0, 24);
        attributeReferralSignup({
          referrerUserId: typeof ref === 'string' ? ref.trim() : undefined,
          referredUserId: regResult.user.id,
          roomId: typeof roomId === 'string' ? roomId.trim() : undefined,
          deviceSignalHash
        });
      } catch {
        // non-fatal referral attribution
      }
    }

    // Auto-create session on successful registration
    const userAgent = req.headers.get('user-agent') || undefined;
    const session = createSession(regResult.user.id, userAgent, clientIp, {
      provider: 'email',
      externalUserId: regResult.user.email,
      env
    });
    const persistRes = await persistDatabaseNow(env, hasRoomAttribution ? undefined : { scope: 'auth' });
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
