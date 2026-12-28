// Community OS — Telegram Bot Command Sync & Safe Dev Polling Guard
// Prevents getUpdates polling conflicts when an active HTTPS webhook is registered.
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import {
  dispatchTelegramReply,
  processTelegramUpdate,
  syncTelegramBotCommands
} from '@/lib/services/telegramBotProcessor';

const globalPollState = globalThis as unknown as {
  __tgPollOffset?: number;
  __tgCommandsSynced?: boolean;
};

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  const db = getDatabase();
  const ownsCommunity = db.communities.some((c) => c.ownerId === authUser.id);
  if (!['platform_admin', 'community_owner'].includes(authUser.platformRole) && !ownsCommunity) {
    return NextResponse.json({ success: false, error: 'Owner or admin access required' }, { status: 403 });
  }
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) {
    return NextResponse.json({ success: false, configured: false, error: 'TELEGRAM_BOT_TOKEN missing' }, { status: 400 });
  }
  const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');

  try {
    const whRes = await fetch(`${tgBase}/bot${token}/getWebhookInfo`);
    const whJson = (await whRes.json()) as any;
    const webhookUrl = whJson.result?.url || '';
    const pendingCount = whJson.result?.pending_update_count || 0;

    return NextResponse.json({
      success: true,
      mode: webhookUrl ? 'webhook' : 'polling_ready',
      webhookUrl: webhookUrl || null,
      pendingUpdates: pendingCount,
      commandsSynced: Boolean(globalPollState.__tgCommandsSynced)
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Status lookup failed' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  const db = getDatabase();
  const ownsCommunity = db.communities.some((c) => c.ownerId === authUser.id);
  if (!['platform_admin', 'community_owner'].includes(authUser.platformRole) && !ownsCommunity) {
    return NextResponse.json({ success: false, error: 'Owner or admin access required' }, { status: 403 });
  }

  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) {
    return NextResponse.json({ success: false, error: 'TELEGRAM_BOT_TOKEN is not configured' }, { status: 400 });
  }
  const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');

  try {
    const body = ((await req.json().catch(() => ({}))) || {}) as {
      syncCommands?: boolean;
      commandsOnly?: boolean;
      limit?: number;
    };
    let commandsResult: { ok: boolean; count?: number; description?: string } | null = null;

    if (body.syncCommands !== false || body.commandsOnly || !globalPollState.__tgCommandsSynced) {
      commandsResult = await syncTelegramBotCommands(token, env);
      if (commandsResult.ok) {
        globalPollState.__tgCommandsSynced = true;
      }
    }

    if (body.commandsOnly) {
      return NextResponse.json({
        success: Boolean(commandsResult?.ok ?? true),
        mode: 'commands_sync',
        commandsSynced: commandsResult?.ok ?? true,
        commandsCount: commandsResult?.count || 0,
        message: commandsResult?.ok
          ? 'Telegram slash command menus synced across private and group scopes.'
          : commandsResult?.description || 'Failed to sync commands.'
      });
    }

    // Strict guard: never run getUpdates while webhook is active or in production
    const whRes = await fetch(`${tgBase}/bot${token}/getWebhookInfo`);
    const whJson = (await whRes.json()) as any;
    const webhookUrl = whJson.result?.url || '';

    if (webhookUrl) {
      return NextResponse.json(
        {
          success: false,
          mode: 'webhook',
          webhookUrl,
          commandsSynced: commandsResult?.ok ?? true,
          error:
            'Polling (getUpdates) is blocked because an active HTTPS Telegram webhook is configured. Disable the webhook only for local tunneling.'
        },
        { status: 409 }
      );
    }

    if (env.NODE_ENV === 'production') {
      return NextResponse.json(
        {
          success: false,
          mode: 'webhook_required',
          error: 'Production runtime requires HTTPS webhooks via /api/telegram/register-webhook instead of polling.'
        },
        { status: 409 }
      );
    }

    // Pull pending updates via getUpdates (only when webhook is unset & non-production)
    const offsetParam = globalPollState.__tgPollOffset ? `&offset=${globalPollState.__tgPollOffset}` : '';
    const limit = Math.min(Math.max(Number(body.limit || 20), 1), 50);
    const updatesRes = await fetch(
      `${tgBase}/bot${token}/getUpdates?limit=${limit}&timeout=0${offsetParam}&allowed_updates=${encodeURIComponent(
        JSON.stringify(['message', 'edited_message', 'channel_post', 'callback_query', 'my_chat_member', 'chat_member'])
      )}`
    );
    const updatesJson = (await updatesRes.json()) as any;
    if (!updatesJson.ok) {
      return NextResponse.json({
        success: false,
        error: updatesJson.description || 'Failed to fetch Telegram updates'
      }, { status: 400 });
    }

    const updates: any[] = Array.isArray(updatesJson.result) ? updatesJson.result : [];
    let processedCount = 0;
    let repliedCount = 0;
    let maxUpdateId = globalPollState.__tgPollOffset ? globalPollState.__tgPollOffset - 1 : 0;

    for (const upd of updates) {
      if (typeof upd.update_id === 'number' && upd.update_id > maxUpdateId) {
        maxUpdateId = upd.update_id;
      }
      if (upd.update_id !== undefined && upd.update_id !== null) {
        const dedupeKey = `tg_upd_${upd.update_id}`;
        const accepted = await dbOperations.recordWebhookInteractionIdAsync(dedupeKey, 'telegram', env);
        if (!accepted) {
          continue;
        }
      }
      const reply = await processTelegramUpdate(upd, env);
      processedCount++;
      if ((reply.method === 'sendMessage' || reply.method === 'editMessageText') && !reply.duplicate) {
        const sent = await dispatchTelegramReply(token, reply, env);
        if (sent.sent) repliedCount++;
      }
    }

    if (maxUpdateId > 0) {
      globalPollState.__tgPollOffset = maxUpdateId + 1;
      await fetch(`${tgBase}/bot${token}/getUpdates?offset=${globalPollState.__tgPollOffset}&limit=1&timeout=0`).catch(() => {});
    }

    if (processedCount > 0) {
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        return NextResponse.json(
          { success: false, error: persistRes.error || 'Failed to persist processed Telegram updates.' },
          { status: 503 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      mode: 'polling',
      commandsSynced: commandsResult?.ok ?? true,
      processedCount,
      repliedCount,
      message:
        processedCount > 0
          ? `Processed ${processedCount} Telegram update(s) and sent ${repliedCount} reply(ies).`
          : 'Synced bot commands. No new pending Telegram updates right now.'
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Polling failed' }, { status: 500 });
  }
}
