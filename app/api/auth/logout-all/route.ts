import { NextRequest, NextResponse } from 'next/server';
import {
  clearSessionCookie,
  destroyAllUserSessionsAsync,
  getAuthenticatedUserFromRequest
} from '@/lib/services/auth';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env, { scope: 'auth' });
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }

  await destroyAllUserSessionsAsync(authUser.id, env);
  await persistDatabaseNow(env, { scope: 'auth' });

  const res = NextResponse.json({ success: true, message: 'All active sessions invalidated.' });
  clearSessionCookie(res, { req });
  return res;
}
