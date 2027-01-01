import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase, saveDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl, verifyCsrfProtection } from '@/lib/services/securityConfig';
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
      { success: true, data, isSelf },
      { headers: { 'Cache-Control': isSelf ? 'private, no-store' : 'public, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load weekly recap' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ userId: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed.' }, { status: 403 });
    }
    await ensureDatabaseHydrated(env);
    const { userId } = await context.params;
    const viewer = await getAuthenticatedUserFromRequest(req, env).catch(() => null);
    if (!viewer) {
      return NextResponse.json({ success: false, error: 'Sign in required.' }, { status: 401 });
    }
    if (viewer.id !== userId) {
      return NextResponse.json({ success: false, error: 'Forbidden: only the story owner can edit it.' }, { status: 403 });
    }
    const rawBody = await req.json().catch(() => ({}));
    const body: Record<string, unknown> =
      rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : {};
    const db = getDatabase();
    const user = (db.users || []).find((u) => u.id === userId);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
    }
    const prevPrivacy = user.privacy;
    user.privacy = {
      ...prevPrivacy,
      showBio: prevPrivacy?.showBio ?? true,
      showSkills: prevPrivacy?.showSkills ?? true,
      showVerifiedOnly: prevPrivacy?.showVerifiedOnly ?? false,
      allowDiscovery: prevPrivacy?.allowDiscovery ?? true,
      allowCrossCommunitySharing: prevPrivacy?.allowCrossCommunitySharing ?? true,
      shareableRecordIds: prevPrivacy?.shareableRecordIds ?? []
    };
    if (typeof body.showRecap === 'boolean') {
      user.privacy.showRecap = body.showRecap;
    }
    if (typeof body.weeklyStoryNote === 'string') {
      user.privacy.weeklyStoryNote = body.weeklyStoryNote.trim().slice(0, 400);
    }
    if (Array.isArray(body.weeklyStoryHiddenKeys)) {
      const cleaned = Array.from(
        new Set(
          body.weeklyStoryHiddenKeys
            .filter((k: unknown): k is string => typeof k === 'string')
            .map((k: string) => k.trim().slice(0, 160))
            .filter(Boolean)
        )
      ).slice(0, 50) as string[];
      user.privacy.weeklyStoryHiddenKeys = cleaned;
    }
    saveDatabase(db);
    const appUrl = getVerifiedAppUrl(env);
    const data = buildPublicWeeklyRecapData(db, userId, appUrl, { isSelf: true });
    return NextResponse.json(
      { success: true, data, isSelf: true },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update weekly story settings' },
      { status: 500 }
    );
  }
}
