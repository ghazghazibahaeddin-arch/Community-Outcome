import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, isMembershipActive, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';

function safeEqualSecret(provided: string, expected: string): boolean {
  const ha = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function handleScheduledExecution(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const cronSecret = env.CRON_SECRET?.trim();
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (cronSecret) {
      if (!bearer || !safeEqualSecret(bearer, cronSecret)) {
        return NextResponse.json({ success: false, error: 'Unauthorized cron execution token' }, { status: 401 });
      }
    } else if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') {
      return NextResponse.json(
        { success: false, error: 'CRON_SECRET is not configured in this environment' },
        { status: 503 }
      );
    } else {
      await ensureDatabaseHydrated(env);
      const authUser = await getAuthenticatedUserFromRequest(req, env);
      const { getDatabase } = await import('@/lib/db/store');
      const db = getDatabase();
      const ownsOrAdminsAny = Boolean(
        authUser &&
          (db.communities.some((c) => c.ownerId === authUser.id) ||
            db.memberships.some(
              (m) => m.userId === authUser.id && isMembershipActive(m) && ['community_owner', 'admin'].includes(m.role)
            ))
      );
      if (!authUser || (!['platform_admin', 'community_owner'].includes(authUser.platformRole) && !ownsOrAdminsAny)) {
        return NextResponse.json({ success: false, error: 'CRON_SECRET or authenticated admin required' }, { status: 401 });
      }
    }

    await ensureDatabaseHydrated(env);
    const result = await dbOperations.processDueScheduledPosts(env);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Persistent database sync failed' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      ...result,
      processedCount: result.processed,
      executedAt: new Date().toISOString()
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, context?: any) {
  return handleScheduledExecution(req, context);
}

export async function GET(req: NextRequest, context?: any) {
  return handleScheduledExecution(req, context);
}
