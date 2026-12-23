import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { buildPublicCommunitySummary } from '@/lib/services/publicDiscoveryService';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  try {
    await ensureDatabaseHydrated(env);
    const { slug } = await context.params;
    const db = getDatabase();
    const appUrl = getVerifiedAppUrl(env);
    const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');

    const normalizedSlug = (slug || '').trim().toLowerCase();
    const rawComm = (db.communities || []).find(
      (c) => (c.slug || '').toLowerCase() === normalizedSlug || (c.id || '').toLowerCase() === normalizedSlug
    );
    if (!rawComm) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const summary = buildPublicCommunitySummary(db, slug, appUrl, botUsername);
    if (!summary) {
      return NextResponse.json(
        {
          success: false,
          private: true,
          error: 'This community is invite-only and not publicly listed.'
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { success: true, data: summary },
      { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load public community' }, { status: 500 });
  }
}
