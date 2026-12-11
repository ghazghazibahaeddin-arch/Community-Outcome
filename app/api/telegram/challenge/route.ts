// Community OS — Telegram Group Connection Challenge Generator
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    const parsedBody = await safeParseJsonBody<{ communityId?: string; groupId?: string }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { communityId, groupId } = parsedBody.data;

    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const actorId = authUser.id;
    const role = getUserRoleInCommunity(actorId, communityId);

    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return NextResponse.json({ success: false, error: 'Unauthorized: only community owners can generate connection challenges' }, { status: 403 });
    }

    const db = getDatabase();
    const community = db.communities.find(c => c.id === communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const entitlementCheck = verifyCommunityEntitlement(
      communityId,
      'telegram_group_connect',
      groupId ? String(groupId).trim() : undefined
    );
    if (!entitlementCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: entitlementCheck.reason,
          upgradeUrl: entitlementCheck.upgradeUrl
        },
        { status: 403 }
      );
    }

    // Determine bot identity
    let botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');
    const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
    const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
    if (token) {
      try {
        const getMeRes = await fetch(`${tgBase}/bot${token}/getMe`);
        const getMeJson = (await getMeRes.json()) as any;
        if (getMeJson.ok && getMeJson.result?.username) {
          botUsername = getMeJson.result.username;
        }
      } catch (err) {
        console.warn('[Telegram Challenge] Failed to fetch bot username from getMe:', err);
      }
    }

    const challenge = dbOperations.createGroupConnectionChallenge(communityId, actorId, 'telegram');
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      challenge: {
        code: challenge.code,
        command: `/connect ${challenge.code}`,
        expiresAt: challenge.expiresAt,
        botUsername,
        botLink: `https://t.me/${botUsername}?startgroup=true`,
        communityName: community.name,
        instructions: [
          `1. Open Telegram and add @${botUsername} to your community group.`,
          `2. Promote @${botUsername} to Administrator with "Send Messages" and "Pin Messages" permissions.`,
          `3. Inside the group, send: /connect ${challenge.code}`,
          `4. Community OS webhook will verify your admin permissions and link the group instantly.`
        ]
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
