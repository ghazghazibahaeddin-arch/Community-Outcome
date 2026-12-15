#!/usr/bin/env node
// Community OS — Telegram Webhook Production Registration Script for Cloudflare Workers

const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const appUrl = (process.argv[2] || process.env.APP_URL || 'https://community-outcome.ghazghazibahaeddin.workers.dev').replace(/\/$/, '');

if (!token || !secret) {
  console.error('[Error] TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET environment variables are required.');
  console.error('Usage: TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... node scripts/register_telegram_webhook.mjs https://<worker>.workers.dev');
  process.exit(1);
}

const webhookUrl = `${appUrl}/api/telegram/webhook`;
const sanitizedSecret = secret.trim().replace(/[^A-Za-z0-9_-]/g, '');
if (sanitizedSecret.length < 8) {
  console.error('[Error] TELEGRAM_WEBHOOK_SECRET must contain at least 8 valid [A-Za-z0-9_-] characters.');
  process.exit(1);
}

console.log(`[Telegram Registration] Setting Webhook for @CommunityOutcomeBot`);
console.log(`Target Webhook URL: ${webhookUrl}`);

const TELEGRAM_BOT_COMMANDS = [
  { command: 'start', description: 'Open Community OS hub menu' },
  { command: 'help', description: 'View available commands & usage' },
  { command: 'hub', description: 'Open linked community action hub' },
  { command: 'miniapp', description: 'Launch synced Mini App agent inside group or DM' },
  { command: 'agent', description: 'Open Mini App interactive bot assistant' },
  { command: 'switch', description: 'Switch active linked group or server' },
  { command: 'requests', description: 'Browse & offer help on requests' },
  { command: 'help_request', description: 'Create a help request wizard' },
  { command: 'tasks', description: 'Browse & claim open tasks' },
  { command: 'mytasks', description: 'Private view of your assigned tasks' },
  { command: 'mycontributions', description: 'Private view of your contributions' },
  { command: 'passport', description: 'Private view of your Member Passport' },
  { command: 'contribution', description: 'Submit deliverable evidence wizard' },
  { command: 'polls', description: 'Vote & manage Poll2Plan decisions' },
  { command: 'events', description: 'View upcoming events & toggle RSVP' },
  { command: 'info', description: 'Community rules, stats & overview' },
  { command: 'connect', description: 'Link account (/connect OS-XXXX) or group' },
  { command: 'status', description: 'Check bot, webhook & sync status' },
  { command: 'cancel', description: 'Cancel active wizard' }
];

async function register() {
  try {
    const url = `https://api.telegram.org/bot${token.trim()}/setWebhook`;
    const params = new URLSearchParams({
      url: webhookUrl,
      secret_token: sanitizedSecret,
      allowed_updates: JSON.stringify([
        'message',
        'edited_message',
        'channel_post',
        'callback_query',
        'my_chat_member',
        'chat_member'
      ]),
      drop_pending_updates: 'true'
    });

    const res = await fetch(`${url}?${params.toString()}`);
    const data = await res.json();

    if (data.ok) {
      console.log('✅ Webhook registered successfully!');
      console.log('Telegram API Response:', data);

      for (const scope of [
        { type: 'default' },
        { type: 'all_private_chats' },
        { type: 'all_group_chats' },
        { type: 'all_chat_administrators' }
      ]) {
        const cmdRes = await fetch(`https://api.telegram.org/bot${token.trim()}/setMyCommands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS, scope })
        });
        const cmdJson = await cmdRes.json().catch(() => ({}));
        console.log(`Commands sync (${scope.type}):`, cmdJson.ok ? '✅ OK' : `⚠️ ${cmdJson.description || 'failed'}`);
      }

      // Verify webhook info
      const infoRes = await fetch(`https://api.telegram.org/bot${token.trim()}/getWebhookInfo`);
      const infoData = await infoRes.json();
      console.log('Active Webhook Info:', infoData.result);
    } else {
      console.error('❌ Failed to register webhook:', data.description);
      process.exit(1);
    }
  } catch (err) {
    console.error('❌ Request error:', err.message);
    process.exit(1);
  }
}

register();
