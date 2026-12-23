import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { buildPublicWeeklyRecapData, isPassportPubliclyVisible } from '@/lib/services/publicDiscoveryService';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ userId: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  try {
    await ensureDatabaseHydrated(env);
    const { userId } = await context.params;
    const db = getDatabase();
    const appUrl = getVerifiedAppUrl(env);
    const viewer = await getAuthenticatedUserFromRequest(req, env).catch(() => null);
    const isSelf = Boolean(viewer && (viewer.id === userId || viewer.platformRole === 'platform_admin'));

    const user = (db.users || []).find((u) => u.id === userId);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
    }
    if (!isSelf && (!isPassportPubliclyVisible(user) || user.privacy?.showRecap === false)) {
      return NextResponse.json(
        { success: false, private: true, error: 'This weekly impact recap is private.' },
        { status: 403 }
      );
    }

    const data = buildPublicWeeklyRecapData(db, userId, appUrl, { isSelf });
    if (!data) {
      return NextResponse.json({ success: false, error: 'Weekly recap unavailable' }, { status: 404 });
    }
    return NextResponse.json(
      { success: true, data },
      { headers: { 'Cache-Control': isSelf ? 'private, no-store' : 'public, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load weekly recap' },
      { status: 500 }
    );
  }
}
