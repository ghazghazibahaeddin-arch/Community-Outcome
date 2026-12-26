// Community OS — System Health & Non-Secret Live Readiness Probe
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, isCloudflareWorkerRuntime } from '@/lib/db/store';
import { probeSupabaseHealth } from '@/lib/db/supabase';
import { getRuntimeEnv, resolveRuntimeEnvAsync } from '@/lib/env';
import { getTelegramOidcClientId } from '@/lib/services/securityConfig';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, _context?: any) {
  const probeParam = (req?.nextUrl?.searchParams?.get('probe') || '').trim().toLowerCase();
  const isLivenessProbe = probeParam === 'live' || probeParam === 'liveness';

  const explicitEnv = _context?.env || _context;
  const env = await resolveRuntimeEnvAsync(explicitEnv);
  const inCloudflareWorker = isCloudflareWorkerRuntime();
  const isProd = env.NODE_ENV === 'production';

  if (isLivenessProbe) {
    return NextResponse.json(
      {
        status: 'alive',
        probe: 'liveness',
        environment: isProd ? 'production' : 'development',
        runtime: inCloudflareWorker ? 'cloudflare-workers' : 'nodejs',
        timestamp: new Date().toISOString()
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const dbProbe = await probeSupabaseHealth(env);
  const tgClientId = getTelegramOidcClientId(env);

  const productionPersistenceReady = !isProd || (dbProbe.configured && dbProbe.connected);
  const configuredDbHealthy = !dbProbe.configured || dbProbe.connected;
  const schemaReady = !dbProbe.configured || (dbProbe.connected && dbProbe.schema20261201Applied);
  const healthy = productionPersistenceReady && configuredDbHealthy && schemaReady;

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      probe: 'readiness',
      environment: isProd ? 'production' : 'development',
      runtime: inCloudflareWorker ? 'cloudflare-workers' : 'nodejs',
      dataMode: dbOperations.getDataMode(),
      persistenceMode: dbProbe.configured ? (dbProbe.connected ? 'supabase' : 'supabase_error') : 'local_memory',
      supabaseConfigured: dbProbe.configured,
      supabaseUrlConfigured: dbProbe.urlConfigured,
      supabaseSecretKeyConfigured: dbProbe.secretKeyConfigured,
      supabaseConnected: dbProbe.connected,
      supabaseSchemaReady: dbProbe.schema20261201Applied,
      supabaseLatencyMs: dbProbe.latencyMs ?? null,
      supabaseError: !healthy || (dbProbe.connected && !dbProbe.schema20261201Applied)
        ? dbProbe.error || (isProd && !dbProbe.configured ? 'Supabase persistence is required in production.' : null)
        : null,
      integrations: {
        discordConfigured: Boolean(env.DISCORD_PUBLIC_KEY && env.DISCORD_APPLICATION_ID),
        discordBotTokenConfigured: Boolean(env.DISCORD_BOT_TOKEN),
        discordOAuthSecretConfigured: Boolean(env.DISCORD_CLIENT_SECRET),
        telegramBotConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
        telegramWebhookSecretConfigured: Boolean(env.TELEGRAM_WEBHOOK_SECRET),
        telegramOidcConfigured: Boolean(tgClientId && env.TELEGRAM_BOT_USERNAME),
        telegramOidcCodeFlowConfigured: Boolean(tgClientId && env.TELEGRAM_OIDC_CLIENT_SECRET),
        whopWebhookSecretConfigured: Boolean(env.WHOP_WEBHOOK_SECRET),
        emailProviderConfigured: Boolean(env.RESEND_API_KEY)
      },
      timestamp: new Date().toISOString()
    },
    { status: healthy ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
  );
}
