// Community OS — System Health & Non-Secret Live Readiness Probe
import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, dbOperations, isCloudflareWorkerRuntime } from '@/lib/db/store';
import { probeSupabaseHealth } from '@/lib/db/supabase';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const inCloudflareWorker = isCloudflareWorkerRuntime();
  const isProd = env.NODE_ENV === 'production';

  const dbProbe = await probeSupabaseHealth(env);
  if (dbProbe.configured && dbProbe.connected) {
    await ensureDatabaseHydrated(env);
  }

  const productionPersistenceReady = !isProd || !inCloudflareWorker || (dbProbe.configured && dbProbe.connected);
  const configuredDbHealthy = !dbProbe.configured || dbProbe.connected;
  const healthy = productionPersistenceReady && configuredDbHealthy;

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      environment: isProd ? 'production' : 'development',
      runtime: inCloudflareWorker ? 'cloudflare-workers' : 'nodejs',
      dataMode: dbOperations.getDataMode(),
      supabaseConfigured: dbProbe.configured,
      supabaseConnected: dbProbe.connected,
      supabaseSchemaReady: dbProbe.schema20261201Applied,
      supabaseLatencyMs: dbProbe.latencyMs ?? null,
      supabaseError: !healthy || (dbProbe.connected && !dbProbe.schema20261201Applied) ? dbProbe.error || null : null,
      integrations: {
        discordConfigured: Boolean(env.DISCORD_PUBLIC_KEY && env.DISCORD_APPLICATION_ID),
        discordBotTokenConfigured: Boolean(env.DISCORD_BOT_TOKEN),
        discordOAuthSecretConfigured: Boolean(env.DISCORD_CLIENT_SECRET),
        telegramBotConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
        telegramWebhookSecretConfigured: Boolean(env.TELEGRAM_WEBHOOK_SECRET),
        telegramLoginWidgetConfigured: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_USERNAME),
        whopWebhookSecretConfigured: Boolean(env.WHOP_WEBHOOK_SECRET),
        emailProviderConfigured: Boolean(env.RESEND_API_KEY)
      },
      timestamp: new Date().toISOString()
    },
    { status: healthy ? 200 : 503 }
  );
}
