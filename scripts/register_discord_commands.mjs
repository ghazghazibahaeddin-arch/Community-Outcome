#!/usr/bin/env node
/**
 * Registers the 12 Community OS Discord slash commands with Discord REST API v10.
 * Usage:
 *   node scripts/register_discord_commands.mjs [--guild-id <GUILD_ID>]
 */

import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile() {
  const envPath = path.join(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(k in process.env)) {
      process.env[k] = v;
    }
  }
}

loadEnvFile();

const token = String(process.env.DISCORD_BOT_TOKEN || '').trim();
const appId = String(process.env.DISCORD_APPLICATION_ID || '').trim();
const dcBase = String(process.env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');

const guildFlagIdx = process.argv.indexOf('--guild-id');
const guildId = guildFlagIdx >= 0 ? String(process.argv[guildFlagIdx + 1] || '').trim() : '';

if (!token || !appId) {
  console.error('Missing DISCORD_BOT_TOKEN or DISCORD_APPLICATION_ID in environment.');
  process.exit(1);
}

const commands = [
  { name: 'help', description: 'View Community OS commands and usage guide' },
  { name: 'hub', description: 'Get direct link & interactive summary for Community Action Hub' },
  { name: 'requests', description: 'List active NeedSignal help requests' },
  {
    name: 'help-request',
    description: 'Submit a new structured assistance request',
    options: [
      { name: 'title', description: 'Brief title of the assistance requested (omit to open guided modal)', type: 3, required: false },
      {
        name: 'priority',
        description: 'Urgency level (low, medium, high, urgent)',
        type: 3,
        required: false,
        choices: [
          { name: 'Low', value: 'low' },
          { name: 'Medium', value: 'medium' },
          { name: 'High', value: 'high' },
          { name: 'Urgent', value: 'urgent' }
        ]
      },
      { name: 'description', description: 'Context and deliverables needed', type: 3, required: false }
    ]
  },
  { name: 'tasks', description: 'Browse active QuestLoop tasks and deliverables' },
  { name: 'mytasks', description: 'Privately view tasks assigned to your verified account' },
  { name: 'passport', description: 'Privately view your verified Member Passport and skills' },
  {
    name: 'contribution',
    description: 'Submit verifiable evidence for a task or standalone contribution',
    options: [
      { name: 'task_id', description: 'QuestLoop Task ID (optional)', type: 3, required: false },
      { name: 'evidence_url', description: 'Public https:// deliverable proof URL (omit to open modal)', type: 3, required: false },
      { name: 'notes', description: 'Brief completion summary', type: 3, required: false }
    ]
  },
  { name: 'events', description: 'View upcoming community events, RSVP, and community polls' },
  { name: 'info', description: 'View community overview, rules, and verified stats' },
  {
    name: 'connect',
    description: 'Link your Discord account to your Community OS identity',
    options: [
      { name: 'code', description: 'Optional one-time OS-XXXX code generated in Member Space', type: 3, required: false }
    ]
  },
  { name: 'status', description: 'Check Community OS Gateway and sync status' }
];

const targetUrl = guildId
  ? `${dcBase}/applications/${encodeURIComponent(appId)}/guilds/${encodeURIComponent(guildId)}/commands`
  : `${dcBase}/applications/${encodeURIComponent(appId)}/commands`;

const res = await fetch(targetUrl, {
  method: 'PUT',
  headers: {
    Authorization: `Bot ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'CommunityOS/1.0 (https://community-outcome.ghazghazibahaeddin.workers.dev)'
  },
  body: JSON.stringify(commands)
});

const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error('Discord rejected slash command registration:', res.status, JSON.stringify(data));
  process.exit(1);
}

console.log(`Registered ${Array.isArray(data) ? data.length : commands.length} slash commands (${guildId ? `guild ${guildId}` : 'global'}).`);
