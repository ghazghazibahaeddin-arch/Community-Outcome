import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { getVerifiedAppUrl, isAllowedOrigin, verifyCsrfProtection } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { syncTelegramBotCommands } from '@/lib/services/telegramBotProcessor';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!token) {
      return NextResponse.json({
        configured: false,
        error: 'TELEGRAM_BOT_TOKEN environment variable is not configured'
      }, { status: 400 });
    }

    const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
    const res = await fetch(`${tgBase}/bot${token}/getWebhookInfo`);
    const data = (await res.json()) as any;

    return NextResponse.json({
      success: true,
      expectedWebhookUrl: `${getVerifiedAppUrl(env)}/api/telegram/webhook`,
      webhookInfo: data.result || null
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required to register Telegram webhook' },
        { status: 401 }
      );
    }
    const db = getDatabase();
    const isAdminForCommunity = (communityId: string) =>
      ['platform_admin', 'community_owner'].includes(authUser.platformRole) ||
      ['platform_admin', 'community_owner', 'admin'].includes(getUserRoleInCommunity(authUser.id, communityId));

    const ownsCommunity = db.communities.some((c) => isAdminForCommunity(c.id));
    const isAuthorized =
      ['platform_admin', 'community_owner'].includes(authUser.platformRole) || ownsCommunity;
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: requires community owner or platform admin role' },
        { status: 403 }
      );
    }

    const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!token) {
      return NextResponse.json({
        success: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured in server environment'
      }, { status: 400 });
    }

    const body = ((await req.json().catch(() => ({}))) || {}) as {
      appUrl?: string;
      dropPending?: boolean;
      communityId?: string;
    };
    if (body.communityId) {
      const targetComm = db.communities.find((c) => c.id === body.communityId);
      if (!targetComm) {
        return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
      }
      if (!isAdminForCommunity(targetComm.id)) {
        return NextResponse.json({ success: false, error: 'Owner or admin role required for this community' }, { status: 403 });
      }
    }
    const candidateUrl = body.appUrl ? body.appUrl.trim().replace(/\/$/, '') : '';
    const rawAppUrl = candidateUrl && isAllowedOrigin(candidateUrl, env) ? candidateUrl : getVerifiedAppUrl(env);
    const appUrl = rawAppUrl.trim().replace(/\/$/, '');
    const webhookUrl = `${appUrl}/api/telegram/webhook`;

    const rawSecret = (env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    const sanitizedSecret = rawSecret.replace(/[^A-Za-z0-9_-]/g, '');
    if (!sanitizedSecret || sanitizedSecret.length < 8) {
      return NextResponse.json(
        {
          success: false,
          error: 'TELEGRAM_WEBHOOK_SECRET must be configured (>= 8 valid characters) in server environment'
        },
        { status: 503 }
      );
    }

    const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
    const params = new URLSearchParams({
      url: webhookUrl,
      secret_token: sanitizedSecret,
      allowed_updates: JSON.stringify([
        'message',
        'edited_message',
        'channel_post',
        'callback_query',
        'inline_query',
        'my_chat_member',
        'chat_member'
      ]),
      drop_pending_updates: body.dropPending ? 'true' : 'false'
    });

    const setRes = await fetch(`${tgBase}/bot${token}/setWebhook?${params.toString()}`);
    const setResult = (await setRes.json()) as any;

    if (!setResult.ok) {
      return NextResponse.json({
        success: false,
        error: setResult.description || 'Failed to register webhook with Telegram',
        targetUrl: webhookUrl
      }, { status: 400 });
    }

    const commandsSync = await syncTelegramBotCommands(token, env, appUrl);
    const infoRes = await fetch(`${tgBase}/bot${token}/getWebhookInfo`).catch(() => null);
    const infoData = infoRes ? ((await infoRes.json()) as any) : null;
    const isWebhookActive = Boolean(infoData?.result?.url);

    // Update persisted webhook readiness state on relevant communities
    const targetComms = (body.communityId
      ? db.communities.filter((c) => c.id === body.communityId)
      : db.communities.filter((c) => c.telegramConfig?.connected)
    ).filter((c) => isAdminForCommunity(c.id));
    for (const comm of targetComms) {
      comm.telegramConfig.webhookActive = isWebhookActive;
      comm.telegramConfig.commandsRegistered = commandsSync.count || 0;
      comm.telegramConfig.lastChecked = new Date().toISOString();
      if (comm.telegramConfig.readiness) {
        comm.telegramConfig.readiness.webhookActive = isWebhookActive;
        comm.telegramConfig.readiness.credentialsValid = true;
      }
    }
    saveDatabase(db);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      message: 'Telegram Webhook, scoped command menus & Mini App menu button registered successfully',
      webhookUrl,
      commandsSynced: commandsSync.ok,
      commandsCount: commandsSync.count || 0,
      menuButtonConfigured: Boolean(commandsSync.menuButtonOk),
      webhookInfo: infoData?.result || null,
      telegramResponse: setResult
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
