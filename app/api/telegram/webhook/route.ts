// Community OS — Telegram Bot Webhook Endpoint (Fail-Closed Secret Token Verification & Reliable Dedupe)
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { dbOperations, ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { dispatchTelegramReply, processTelegramUpdate } from '@/lib/services/telegramBotProcessor';
import { safeParseJsonBody } from '@/lib/services/validation';

function safeTimingEqualStrings(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

const SUPPORTED_UPDATE_KEYS = new Set([
  'message',
  'edited_message',
  'channel_post',
  'callback_query',
  'my_chat_member',
  'chat_member'
]);

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const startedAt = Date.now();
  let dedupeKey: string | null = null;

  try {
    // 1. Validate incoming Telegram secret token header (strictly fail-closed in all environments)
    const rawSecret = (env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (!rawSecret) {
      return NextResponse.json(
        { error: 'TELEGRAM_WEBHOOK_SECRET not configured' },
        { status: 503 }
      );
    }

    const headerSecret = (req.headers.get('x-telegram-bot-api-secret-token') || '').trim();
    const sanitizedSecret = rawSecret.replace(/[^A-Za-z0-9_-]/g, '');
    const matchesSanitized = Boolean(headerSecret && sanitizedSecret) && safeTimingEqualStrings(headerSecret, sanitizedSecret);
    const matchesRaw = Boolean(headerSecret) && safeTimingEqualStrings(headerSecret, rawSecret);
    if (!matchesSanitized && !matchesRaw) {
      return NextResponse.json({ error: 'Unauthorized secret token' }, { status: 403 });
    }

    const parsedBody = await safeParseJsonBody<any>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }
    const rawBody = parsedBody.data;
    const hasSupportedUpdate = Object.keys(rawBody || {}).some((k) => SUPPORTED_UPDATE_KEYS.has(k));
    if (!hasSupportedUpdate) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    await ensureDatabaseHydrated(env);

    const updateId = typeof rawBody?.update_id === 'number' ? rawBody.update_id : null;
    if (updateId !== null) {
      dedupeKey = `tg_${updateId}`;
      const accepted = await dbOperations.recordWebhookInteractionIdAsync(dedupeKey, 'telegram', env);
      if (!accepted) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    }

    const reply = await processTelegramUpdate(rawBody, env);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      if (dedupeKey) {
        await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env);
      }
      dbOperations.addBotInteractionLog({
        platform: 'telegram',
        interactionType: 'webhook',
        actionName: 'persist_failed',
        status: 'error',
        errorMessage: persistRes.error || 'Database persistence failed',
        latencyMs: Date.now() - startedAt
      });
      return NextResponse.json(
        { ok: false, error: persistRes.error || 'Database sync failed; update queued for retry' },
        { status: 500 }
      );
    }

    // 2. Actively dispatch reply via Telegram Bot API when token is available
    const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
    if (
      token &&
      (reply.method === 'sendMessage' || reply.method === 'editMessageText' || reply.method === 'answerInlineQuery') &&
      !reply.duplicate
    ) {
      const dispatched = await dispatchTelegramReply(token, reply, env);
      if (!dispatched.sent) {
        if (dedupeKey) {
          await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env).catch(() => {});
        }
        console.error('[Telegram Webhook] reply dispatch failed:', dispatched.error || 'unknown error');
        return NextResponse.json(
          {
            ok: false,
            dispatched: false,
            method: reply.method,
            error: dispatched.error || 'dispatch_failed'
          },
          { status: 502 }
        );
      }
      return NextResponse.json({
        ok: true,
        dispatched: true,
        method: reply.method,
        messageId: dispatched.messageId,
        reply_markup: reply.reply_markup
      });
    }

    return NextResponse.json(reply);
  } catch (err: unknown) {
    if (dedupeKey) {
      await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env).catch(() => {});
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Telegram Webhook Error]:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(_req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  return NextResponse.json({
    status: 'online',
    endpoint: 'Telegram Bot Webhook Endpoint',
    botConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
    webhookSecretConfigured: Boolean(env.TELEGRAM_WEBHOOK_SECRET)
  });
}
