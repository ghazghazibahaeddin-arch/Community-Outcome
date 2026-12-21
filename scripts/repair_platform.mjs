#!/usr/bin/env node
// Community OS — Cloudflare Workers, Bots & Configuration Diagnostic + Repair Utility
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2);
const urlArgIdx = args.indexOf('--url');
const targetUrl =
  urlArgIdx !== -1 && args[urlArgIdx + 1]
    ? args[urlArgIdx + 1].replace(/\/$/, '')
    : (process.env.APP_URL || '').trim().replace(/\/$/, '');

let errors = 0;
let warnings = 0;

function pass(label) {
  console.log(`[PASS] ${label}`);
}
function warn(label, detail = '') {
  warnings++;
  console.warn(`[WARN] ${label}${detail ? ` — ${detail}` : ''}`);
}
function fail(label, detail = '') {
  errors++;
  console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
}

function extractTelegramCommands(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const src = fs.readFileSync(filePath, 'utf-8');
  const match = src.match(/const TELEGRAM_BOT_COMMANDS = \[([\s\S]*?)\];/);
  if (!match) return [];
  return [...match[1].matchAll(/command:\s*'([^']+)'/g)].map((m) => m[1]);
}

function extractDiscordCommands(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const src = fs.readFileSync(filePath, 'utf-8');
  const match = src.match(/const DISCORD_SLASH_COMMANDS = \[([\s\S]*?)\n\];/);
  if (!match) return [];
  return [...match[1].matchAll(/^  \{(?:\s*\n\s*|\s+)name:\s*'([a-z0-9-]+)',/gm)].map((m) => m[1]);
}

async function main() {
  console.log('================================================================');
  console.log('COMMUNITY OS — PLATFORM DIAGNOSTIC & REPAIR CHECK');
  console.log('================================================================\n');

  // 1. Wrangler & OpenNext config
  if (fs.existsSync('wrangler.jsonc')) {
    const wrangler = fs.readFileSync('wrangler.jsonc', 'utf-8');
    if (wrangler.includes('.open-next/worker.js') && wrangler.includes('"nodejs_compat"')) {
      pass('Cloudflare Wrangler config (.open-next/worker.js + nodejs_compat)');
    } else {
      fail('wrangler.jsonc missing .open-next/worker.js or nodejs_compat');
    }
    if (wrangler.includes('"keep_vars": true')) {
      pass('wrangler.jsonc preserves Dashboard variables (keep_vars: true)');
    } else {
      warn('wrangler.jsonc does not set keep_vars: true', 'Dashboard vars may be cleared on deploy');
    }
  } else {
    fail('wrangler.jsonc not found');
  }

  if (fs.existsSync('open-next.config.ts')) {
    pass('open-next.config.ts present');
  } else {
    fail('open-next.config.ts missing');
  }

  // 2. Next.js config compatibility for Cloudflare Workers
  if (fs.existsSync('next.config.ts')) {
    const nextCfg = fs.readFileSync('next.config.ts', 'utf-8');
    if (nextCfg.includes('unoptimized: true')) {
      pass('next.config.ts enables images.unoptimized for Cloudflare Workers');
    } else {
      fail('next.config.ts missing images.unoptimized: true', 'Next.js image optimizer fails without IMAGES binding on Workers');
    }
  } else {
    fail('next.config.ts missing');
  }

  // 3. Store Workers FS safety
  if (fs.existsSync('lib/db/store.ts')) {
    const store = fs.readFileSync('lib/db/store.ts', 'utf-8');
    if (store.includes('canUseLocalFileSystem')) {
      pass('lib/db/store.ts skips synchronous fs writes in Cloudflare Workers & production');
    } else {
      fail('lib/db/store.ts missing canUseLocalFileSystem guard');
    }
  }

  // 4. Telegram command parity (processor vs registration script)
  const procCmds = extractTelegramCommands(path.join('lib', 'services', 'telegramBotProcessor.ts'));
  const scriptCmds = extractTelegramCommands(path.join('scripts', 'register_telegram_webhook.mjs'));
  const missingInScript = procCmds.filter((c) => !scriptCmds.includes(c));
  if (procCmds.length > 0 && missingInScript.length === 0) {
    pass(`Telegram command parity (${procCmds.length}/${scriptCmds.length})`);
  } else {
    fail(
      'Telegram command parity mismatch',
      `processor=${procCmds.length}, script=${scriptCmds.length}, missing=${missingInScript.join(',')}`
    );
  }

  // 4b. Discord slash command parity (route vs CLI registration script)
  const dcRouteCmds = extractDiscordCommands(path.join('app', 'api', 'discord', 'register-commands', 'route.ts'));
  const dcScriptCmds = extractDiscordCommands(path.join('scripts', 'register_discord_commands.mjs'));
  const dcMissing = dcRouteCmds.filter((c) => !dcScriptCmds.includes(c));
  if (dcRouteCmds.length > 0 && dcMissing.length === 0) {
    pass(`Discord command parity (${dcRouteCmds.length}/${dcScriptCmds.length})`);
  } else {
    fail(
      'Discord command parity mismatch',
      `route=${dcRouteCmds.length}, script=${dcScriptCmds.length}, missing=${dcMissing.join(',')}`
    );
  }

  // 5. Required viral/public & bot routes exist
  const requiredRoutes = [
    'app/api/health/route.ts',
    'app/api/data/route.ts',
    'app/api/telegram/webhook/route.ts',
    'app/api/telegram/register-webhook/route.ts',
    'app/api/telegram/miniapp-agent/route.ts',
    'app/api/telegram/chat-picker/route.ts',
    'app/api/discord/interactions/route.ts',
    'app/api/discord/register-commands/route.ts',
    'app/api/referrals/route.ts',
    'app/api/badge/[slug]/route.ts',
    'app/impact/[slug]/page.tsx',
    'app/miniapp/page.tsx'
  ];
  for (const r of requiredRoutes) {
    if (fs.existsSync(r)) {
      pass(`Route present: ${r}`);
    } else {
      fail(`Route missing: ${r}`);
    }
  }

  // 6. Optional live health probe when --url or APP_URL is provided
  if (targetUrl) {
    console.log(`\nProbing live deployment: ${targetUrl}`);
    try {
      const res = await fetch(`${targetUrl}/api/health`, { signal: AbortSignal.timeout(15000) });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        pass(`Live /api/health responded ${res.status} (persistenceMode=${data.persistenceMode || data.dataMode})`);
        if (!data.supabaseConfigured) {
          warn('SUPABASE_URL / SUPABASE_SECRET_KEY not configured on target', 'Use wrangler secret put to enable shared persistence');
        }
        const intg = data.integrations || {};
        if (!intg.discordOAuthSecretConfigured) warn('DISCORD_CLIENT_SECRET missing on target');
        if (!intg.telegramOidcCodeFlowConfigured) warn('TELEGRAM_OIDC_CLIENT_SECRET missing on target');
        if (!intg.whopWebhookSecretConfigured) warn('WHOP_WEBHOOK_SECRET missing on target');
        if (!intg.emailProviderConfigured) warn('RESEND_API_KEY missing on target');
      } else {
        fail(`Live /api/health failed with HTTP ${res.status}`);
      }
    } catch (err) {
      fail('Live /api/health probe unreachable', err?.message || String(err));
    }
  } else {
    warn('No --url or APP_URL passed', 'Skipping live HTTP health check. Example: node scripts/repair_platform.mjs --url http://127.0.0.1:3000');
  }

  console.log('\n================================================================');
  console.log(`REPAIR CHECK SUMMARY: ${errors} FAIL(s), ${warnings} WARN(s)`);
  console.log('================================================================');
  if (errors > 0) process.exit(1);
}

main();
