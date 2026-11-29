// Community OS — System Health & Non-Secret Readiness Probe
import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, dbOperations } from '@/lib/db/store';
import { isSupabaseConfigured } from '@/lib/db/supabase';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  await ensureDatabaseHydrated(env);

  const isProd = env.NODE_ENV === 'production';
  return NextResponse.json({
    status: 'ok',
    environment: isProd ? 'production' : 'development',
    dataMode: dbOperations.getDataMode(),
    supabaseConfigured: isSupabaseConfigured(env),
    integrations: {
      discordConfigured: Boolean(env.DISCORD_PUBLIC_KEY && env.DISCORD_APPLICATION_ID),
      telegramBotConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
      telegramWebhookSecretConfigured: Boolean(env.TELEGRAM_WEBHOOK_SECRET),
      whopWebhookSecretConfigured: Boolean(env.WHOP_WEBHOOK_SECRET),
      emailProviderConfigured: Boolean(env.RESEND_API_KEY)
    },
    timestamp: new Date().toISOString()
  });
}
