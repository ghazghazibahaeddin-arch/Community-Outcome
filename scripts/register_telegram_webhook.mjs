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

const TELEGRAM_MEMBER_COMMANDS = [
  { command: 'start', description: 'Open Community OS hub menu' },
  { command: 'help', description: 'View available commands & usage' },
  { command: 'hub', description: 'Open linked community action hub' },
  { command: 'community', description: 'Community overview & public link' },
  { command: 'profile', description: 'Your passport, skills & proof links' },
  { command: 'miniapp', description: 'Launch interactive group Mini App agent' },
  { command: 'agent', description: 'Open Mini App bot agent for this group' },
  { command: 'switch', description: 'Switch active server or Telegram group' },
  { command: 'request', description: 'Create a help request wizard' },
  { command: 'requests', description: 'Browse & offer help on requests' },
  { command: 'offer', description: 'Browse & respond to help offers' },
  { command: 'offers', description: 'Review & respond to assistance offers' },
  { command: 'contribute', description: 'Submit deliverable evidence wizard' },
  { command: 'tasks', description: 'Browse & claim open tasks' },
  { command: 'mytasks', description: 'Private view of your assigned tasks' },
  { command: 'mycontributions', description: 'Private view of your contributions' },
  { command: 'commitments', description: 'View & confirm your PromiseGraph commitments' },
  { command: 'passport', description: 'Private view of your Member Passport' },
  { command: 'portfolio', description: 'View & manage Outcome Portfolio' },
  { command: 'challenges', description: 'View active community challenges' },
  { command: 'impact', description: 'Your verified impact, badges & recap' },
  { command: 'settings', description: 'Privacy & notification preferences' },
  { command: 'trust', description: 'Mutual attestations & TrustGraph' },
  { command: 'knowledge', description: 'Search or publish knowledge guides' },
  { command: 'experts', description: 'Browse experts & book 1:1 office hours' },
  { command: 'polls', description: 'Vote & inspect community polls' },
  { command: 'events', description: 'View upcoming events & toggle RSVP' },
  { command: 'discover', description: 'Discover & Play: check-in, quests, QOTD & kudos' },
  { command: 'checkin', description: 'Record optional daily check-in & streak' },
  { command: 'qotd', description: 'View or answer Question of the Day' },
  { command: 'kudos', description: 'Send peer Kudos linked to real community work' },
  { command: 'leaderboard', description: 'Weekly verified impact leaderboard' },
  { command: 'notifications', description: 'Private view of unread notifications' },
  { command: 'info', description: 'Community rules, stats & overview' },
  { command: 'connect', description: 'Link account (/connect OS-XXXX) or group' },
  { command: 'cancel', description: 'Cancel active wizard' }
];

const TELEGRAM_ADMIN_COMMANDS = [
  ...TELEGRAM_MEMBER_COMMANDS,
  { command: 'setup', description: '[Admin] Integration mode & permission health' },
  { command: 'announce', description: '[Admin] Publish community announcement' },
  { command: 'stats', description: '[Admin] Workspace KPIs & verified totals' },
  { command: 'review', description: '[Admin] Review pending contribution evidence' },
  { command: 'admin', description: '[Admin] Open owner/admin control menu' },
  { command: 'poll', description: '[Admin] Launch a community decision poll' },
  { command: 'event_create', description: '[Admin] Schedule a new community event' },
  { command: 'shield', description: '[Admin] Community Shield moderation controls' },
  { command: 'disputes', description: '[Admin] File, review & resolve disputes' },
  { command: 'status', description: '[Admin] Check bot, webhook & sync status' }
];

const EXPECTED_ALLOWED_UPDATES = [
  'message',
  'edited_message',
  'channel_post',
  'callback_query',
  'inline_query',
  'my_chat_member',
  'chat_member'
];

async function register() {
  try {
    const url = `https://api.telegram.org/bot${token.trim()}/setWebhook`;
    const params = new URLSearchParams({
      url: webhookUrl,
      secret_token: sanitizedSecret,
      allowed_updates: JSON.stringify(EXPECTED_ALLOWED_UPDATES),
      drop_pending_updates: 'true'
    });

    const res = await fetch(`${url}?${params.toString()}`);
    const data = await res.json();

    if (data.ok) {
      console.log('✅ Webhook registered successfully!');
      console.log('Telegram API Response:', data);

      for (const entry of [
        { scope: { type: 'default' }, commands: TELEGRAM_MEMBER_COMMANDS },
        { scope: { type: 'all_private_chats' }, commands: TELEGRAM_MEMBER_COMMANDS },
        { scope: { type: 'all_group_chats' }, commands: TELEGRAM_MEMBER_COMMANDS },
        { scope: { type: 'all_chat_administrators' }, commands: TELEGRAM_ADMIN_COMMANDS }
      ]) {
        const cmdRes = await fetch(`https://api.telegram.org/bot${token.trim()}/setMyCommands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ commands: entry.commands, scope: entry.scope })
        });
        const cmdJson = await cmdRes.json().catch(() => ({}));
        console.log(
          `Commands sync (${entry.scope.type}, ${entry.commands.length}):`,
          cmdJson.ok ? '✅ OK' : `⚠️ ${cmdJson.description || 'failed'}`
        );
      }

      if (appUrl.startsWith('https://')) {
        const menuRes = await fetch(`https://api.telegram.org/bot${token.trim()}/setChatMenuButton`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            menu_button: {
              type: 'web_app',
              text: 'Community OS',
              web_app: { url: `${appUrl}/miniapp` }
            }
          })
        });
        const menuJson = await menuRes.json().catch(() => ({}));
        console.log(
          `Mini App Menu Button (${appUrl}/miniapp):`,
          menuJson.ok ? '✅ OK' : `⚠️ ${menuJson.description || 'failed'}`
        );
      } else {
        console.log('⚠️ Skipping setChatMenuButton: Telegram requires an HTTPS appUrl.');
      }

      // Verify webhook info
      const infoRes = await fetch(`https://api.telegram.org/bot${token.trim()}/getWebhookInfo`);
      const infoData = await infoRes.json();
      console.log('Active Webhook Info:', infoData.result);
      const activeUpdates = Array.isArray(infoData.result?.allowed_updates) ? infoData.result.allowed_updates : [];
      const missingUpdates = EXPECTED_ALLOWED_UPDATES.filter((u) => !activeUpdates.includes(u));
      if (missingUpdates.length > 0) {
        console.warn('⚠️ Missing allowed_updates:', missingUpdates);
      } else {
        console.log('✅ All required allowed_updates active (including my_chat_member & chat_member).');
      }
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
