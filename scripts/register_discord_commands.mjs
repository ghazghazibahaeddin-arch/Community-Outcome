#!/usr/bin/env node
/**
 * Registers all 32 Community OS Discord slash commands with Discord REST API v10.
 * Kept in exact parity with app/api/discord/register-commands/route.ts.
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

const DISCORD_SLASH_COMMANDS = [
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
  { name: 'polls', description: 'Vote in active Poll2Plan polls and inspect decisions' },
  {
    name: 'poll',
    description: 'Create a new Poll2Plan decision poll',
    options: [
      { name: 'question', description: 'Poll question (omit to open guided modal)', type: 3, required: false },
      { name: 'options', description: 'Comma-separated options (e.g. Option A, Option B, Option C)', type: 3, required: false }
    ]
  },
  { name: 'mycontributions', description: 'Privately view your submitted contributions, requests, and offers' },
  { name: 'offers', description: 'Inspect open helper offers and accept or decline proposals' },
  { name: 'commitments', description: 'View and fulfill active PromiseGraph commitments' },
  { name: 'switch', description: 'Switch your active community across linked servers and groups' },
  { name: 'notifications', description: 'Privately view your Community OS inbox and unread alerts' },
  { name: 'sync-roles', description: 'Synchronize Discord server roles from your Community OS role & verified skills' },
  { name: 'info', description: 'View community overview, rules, and verified stats' },
  {
    name: 'connect',
    description: 'Link your Discord account to your Community OS identity',
    options: [
      { name: 'code', description: 'Optional one-time OS-XXXX code generated in Member Space', type: 3, required: false }
    ]
  },
  {
    name: 'portfolio',
    description: 'View and publish verified outcomes in your Outcome Portfolio',
    options: [
      { name: 'title', description: 'Optional outcome title to log directly (omit to view or open modal)', type: 3, required: false },
      { name: 'result', description: 'Delivered outcome summary', type: 3, required: false },
      { name: 'evidence_url', description: 'Optional public https:// evidence URL', type: 3, required: false }
    ]
  },
  {
    name: 'trust',
    description: 'TrustGraph mutual attestations — inspect, create, or co-sign peer attestations',
    options: [
      { name: 'counterparty', description: 'Member @username or user ID (omit to view attestations)', type: 3, required: false },
      { name: 'objective', description: 'Shared deliverable or collaboration objective', type: 3, required: false },
      { name: 'statement', description: 'Attestation statement', type: 3, required: false }
    ]
  },
  {
    name: 'disputes',
    description: 'File, review, resolve, or appeal community disputes',
    options: [
      { name: 'reason', description: 'Optional dispute summary (omit to inspect open disputes)', type: 3, required: false },
      { name: 'contribution_id', description: 'Optional contribution ID under dispute', type: 3, required: false }
    ]
  },
  {
    name: 'shield',
    description: 'Community Shield moderation queue & member actions (warn/suspend/reinstate)',
    options: [
      {
        name: 'action',
        description: 'Moderation action to run (moderators/owners only)',
        type: 3,
        required: false,
        choices: [
          { name: 'Warn Member', value: 'warn' },
          { name: 'Suspend Member', value: 'suspend' },
          { name: 'Reinstate Member', value: 'reinstate' }
        ]
      },
      { name: 'target', description: 'Target member @username, name, or user ID', type: 3, required: false },
      { name: 'reason', description: 'Moderation rationale', type: 3, required: false }
    ]
  },
  {
    name: 'knowledge',
    description: 'Search Community OS knowledge base & trusted source cards or publish an article',
    options: [
      { name: 'query', description: 'Optional search term (omit to browse latest guides)', type: 3, required: false }
    ]
  },
  {
    name: 'experts',
    description: 'Browse community experts & book 1:1 office hours',
    options: [
      { name: 'expert', description: 'Optional expert number, name, or profile ID to book', type: 3, required: false },
      { name: 'slot', description: 'Requested date/time slot', type: 3, required: false },
      { name: 'topic', description: 'Topic for your 1:1 session', type: 3, required: false }
    ]
  },
  {
    name: 'event-create',
    description: 'Schedule a new community event and notify channels (organizers & staff)',
    options: [
      { name: 'title', description: 'Event title (omit to open interactive modal)', type: 3, required: false },
      { name: 'date', description: 'Event date/time (e.g. 2026-12-20 18:00 UTC)', type: 3, required: false },
      { name: 'location', description: 'Location or Voice/Meeting link', type: 3, required: false }
    ]
  },
  { name: 'discover', description: 'Open Discover & Play: daily check-in, mini quest, challenges, badges & QOTD' },
  {
    name: 'checkin',
    description: 'Record your optional daily check-in and view your streak',
    options: [
      { name: 'note', description: 'Optional focus or check-in note for today', type: 3, required: false }
    ]
  },
  {
    name: 'qotd',
    description: 'View or answer today’s Question of the Day',
    options: [
      { name: 'answer', description: 'Your answer (omit to view QOTD or open answer modal)', type: 3, required: false }
    ]
  },
  { name: 'kudos', description: 'Send appreciation linked to a real contribution, task, offer, or outcome' },
  { name: 'leaderboard', description: 'View weekly opt-in leaderboard weighted by verified outcomes' },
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
  body: JSON.stringify(DISCORD_SLASH_COMMANDS)
});

const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error('Discord rejected slash command registration:', res.status, JSON.stringify(data));
  process.exit(1);
}

console.log(`Registered ${Array.isArray(data) ? data.length : DISCORD_SLASH_COMMANDS.length} slash commands (${guildId ? `guild ${guildId}` : 'global'}).`);
