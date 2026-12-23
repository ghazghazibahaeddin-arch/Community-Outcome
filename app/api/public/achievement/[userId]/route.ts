import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { buildPublicAchievementData, isPassportPubliclyVisible } from '@/lib/services/publicDiscoveryService';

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
    const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');
    const viewer = await getAuthenticatedUserFromRequest(req, env).catch(() => null);
    const isSelf = Boolean(viewer && (viewer.id === userId || viewer.platformRole === 'platform_admin'));

    const user = (db.users || []).find((u) => u.id === userId);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
    }
    if (!isSelf && !isPassportPubliclyVisible(user)) {
      return NextResponse.json(
        { success: false, private: true, error: 'This achievement card is private.' },
        { status: 403 }
      );
    }

    const data = buildPublicAchievementData(db, userId, appUrl, { isSelf, botUsername });
    if (!data) {
      return NextResponse.json({ success: false, error: 'Achievement card unavailable' }, { status: 404 });
    }
    return NextResponse.json(
      { success: true, data },
      { headers: { 'Cache-Control': isSelf ? 'private, no-store' : 'public, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load achievement card' },
      { status: 500 }
    );
  }
}
