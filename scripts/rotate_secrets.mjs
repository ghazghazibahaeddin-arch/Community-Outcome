#!/usr/bin/env node
// Community OS — Cryptographic Secret Rotation Generator (Zero Disk Persistence)
// Generates strong CSPRNG secrets and prints exact wrangler secret put commands.
import crypto from 'crypto';

const ROTATABLE_SECRETS = {
  TELEGRAM_WEBHOOK_SECRET: {
    description: 'Verifies x-telegram-bot-api-secret-token on /api/telegram/webhook',
    generate: () => crypto.randomBytes(32).toString('base64url').replace(/[^A-Za-z0-9_-]/g, ''),
    postStep: 'Re-run `npm run telegram:register` so Telegram uses the new secret token.'
  },
  CRON_SECRET: {
    description: 'Authorizes scheduled post execution on /api/cron/process-scheduled',
    generate: () => crypto.randomBytes(32).toString('hex'),
    postStep: 'Update your Cloudflare Cron Trigger / external scheduler Authorization Bearer header.'
  },
  WEBHOOK_ENCRYPTION_KEY: {
    description: 'Encrypts outbound webhook signing secrets (AES-256-GCM)',
    generate: () => crypto.randomBytes(32).toString('base64url'),
    postStep: 'Re-save existing outbound webhooks in Owner Workspace if rotating an active key.'
  },
  SESSION_SIGNING_SECRET: {
    description: 'HMAC signs OAuth state cookies & session CSRF helpers',
    generate: () => crypto.randomBytes(32).toString('base64url'),
    postStep: 'In-flight OAuth logins will need to restart after rotation.'
  }
};

const args = process.argv.slice(2);
const keyFlagIdx = args.indexOf('--key');
const requestedKey = keyFlagIdx !== -1 ? args[keyFlagIdx + 1] : null;
const printValues = args.includes('--print');

const targetKeys = requestedKey
  ? [requestedKey].filter((k) => Boolean(ROTATABLE_SECRETS[k]))
  : Object.keys(ROTATABLE_SECRETS);

if (requestedKey && targetKeys.length === 0) {
  console.error(`Unknown key "${requestedKey}". Supported: ${Object.keys(ROTATABLE_SECRETS).join(', ')}`);
  process.exit(1);
}

console.log('================================================================');
console.log('COMMUNITY OS — CLOUDFLARE SECRET ROTATION ASSISTANT');
console.log('================================================================');
console.log('Note: Nothing is written to disk or git. Copy directly into Cloudflare.\n');

for (const key of targetKeys) {
  const spec = ROTATABLE_SECRETS[key];
  console.log(`## ${key}`);
  console.log(`Purpose: ${spec.description}`);
  if (printValues) {
    const value = spec.generate();
    console.log(`Generated value: ${value}`);
    console.log(`Upload command:  printf '%s' '${value}' | npx wrangler secret put ${key}`);
  } else {
    console.log(`Upload command:  npx wrangler secret put ${key}`);
    console.log(`Generate locally: node scripts/rotate_secrets.mjs --key ${key} --print`);
  }
  console.log(`After rotation:  ${spec.postStep}\n`);
}

console.log('External provider secrets to rotate inside their dashboards:');
console.log('  - SUPABASE_SECRET_KEY          -> npx wrangler secret put SUPABASE_SECRET_KEY');
console.log('  - TELEGRAM_BOT_TOKEN           -> npx wrangler secret put TELEGRAM_BOT_TOKEN');
console.log('  - TELEGRAM_OIDC_CLIENT_SECRET  -> npx wrangler secret put TELEGRAM_OIDC_CLIENT_SECRET');
console.log('  - DISCORD_BOT_TOKEN            -> npx wrangler secret put DISCORD_BOT_TOKEN');
console.log('  - DISCORD_CLIENT_SECRET        -> npx wrangler secret put DISCORD_CLIENT_SECRET');
console.log('  - WHOP_WEBHOOK_SECRET          -> npx wrangler secret put WHOP_WEBHOOK_SECRET');
console.log('  - RESEND_API_KEY               -> npx wrangler secret put RESEND_API_KEY');
console.log('================================================================');
