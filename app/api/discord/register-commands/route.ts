import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';

const DISCORD_SLASH_COMMANDS = [
  {
    name: 'help',
    description: 'View Community OS commands and usage guide'
  },
  {
    name: 'hub',
    description: 'Get direct link & interactive summary for Community Action Hub'
  },
  {
    name: 'requests',
    description: 'List active NeedSignal help requests'
  },
  {
    name: 'help-request',
    description: 'Submit a new structured assistance request',
    options: [
      {
        name: 'title',
        description: 'Brief title of the assistance requested (omit to open guided modal)',
        type: 3,
        required: false
      },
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
      {
        name: 'description',
        description: 'Context and deliverables needed',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'tasks',
    description: 'Browse active QuestLoop tasks and deliverables'
  },
  {
    name: 'mytasks',
    description: 'Privately view tasks assigned to your verified account'
  },
  {
    name: 'passport',
    description: 'Privately view your verified Member Passport and skills'
  },
  {
    name: 'contribution',
    description: 'Submit verifiable evidence for a task or standalone contribution',
    options: [
      {
        name: 'task_id',
        description: 'QuestLoop Task ID (optional)',
        type: 3,
        required: false
      },
      {
        name: 'evidence_url',
        description: 'Public https:// deliverable proof URL (omit to open modal)',
        type: 3,
        required: false
      },
      {
        name: 'notes',
        description: 'Brief completion summary',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'events',
    description: 'View upcoming community events, RSVP, and community polls'
  },
  {
    name: 'polls',
    description: 'Vote in active Poll2Plan polls and inspect decisions'
  },
  {
    name: 'poll',
    description: 'Create a new Poll2Plan decision poll',
    options: [
      {
        name: 'question',
        description: 'Poll question (omit to open guided modal)',
        type: 3,
        required: false
      },
      {
        name: 'options',
        description: 'Comma-separated options (e.g. Option A, Option B, Option C)',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'mycontributions',
    description: 'Privately view your submitted contributions, requests, and offers'
  },
  {
    name: 'offers',
    description: 'Inspect open helper offers and accept or decline proposals'
  },
  {
    name: 'commitments',
    description: 'View and fulfill active PromiseGraph commitments'
  },
  {
    name: 'switch',
    description: 'Switch your active community across linked servers and groups'
  },
  {
    name: 'notifications',
    description: 'Privately view your Community OS inbox and unread alerts'
  },
  {
    name: 'sync-roles',
    description: 'Synchronize Discord server roles from your Community OS role & verified skills'
  },
  {
    name: 'info',
    description: 'View community overview, rules, and verified stats'
  },
  {
    name: 'connect',
    description: 'Link your Discord account to your Community OS identity',
    options: [
      {
        name: 'code',
        description: 'Optional one-time OS-XXXX code generated in Member Space',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'portfolio',
    description: 'View and publish verified outcomes in your Outcome Portfolio',
    options: [
      {
        name: 'title',
        description: 'Optional outcome title to log directly (omit to view or open modal)',
        type: 3,
        required: false
      },
      {
        name: 'result',
        description: 'Delivered outcome summary',
        type: 3,
        required: false
      },
      {
        name: 'evidence_url',
        description: 'Optional public https:// evidence URL',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'trust',
    description: 'TrustGraph mutual attestations — inspect, create, or co-sign peer attestations',
    options: [
      {
        name: 'counterparty',
        description: 'Member @username or user ID (omit to view attestations)',
        type: 3,
        required: false
      },
      {
        name: 'objective',
        description: 'Shared deliverable or collaboration objective',
        type: 3,
        required: false
      },
      {
        name: 'statement',
        description: 'Attestation statement',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'disputes',
    description: 'File, review, resolve, or appeal community disputes',
    options: [
      {
        name: 'reason',
        description: 'Optional dispute summary (omit to inspect open disputes)',
        type: 3,
        required: false
      },
      {
        name: 'contribution_id',
        description: 'Optional contribution ID under dispute',
        type: 3,
        required: false
      }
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
      {
        name: 'target',
        description: 'Target member @username, name, or user ID',
        type: 3,
        required: false
      },
      {
        name: 'reason',
        description: 'Moderation rationale',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'knowledge',
    description: 'Search Community OS knowledge base & trusted source cards or publish an article',
    options: [
      {
        name: 'query',
        description: 'Optional search term (omit to browse latest guides)',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'experts',
    description: 'Browse community experts & book 1:1 office hours',
    options: [
      {
        name: 'expert',
        description: 'Optional expert number, name, or profile ID to book',
        type: 3,
        required: false
      },
      {
        name: 'slot',
        description: 'Requested date/time slot',
        type: 3,
        required: false
      },
      {
        name: 'topic',
        description: 'Topic for your 1:1 session',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'event-create',
    description: 'Schedule a new community event and notify channels (organizers & staff)',
    options: [
      {
        name: 'title',
        description: 'Event title (omit to open interactive modal)',
        type: 3,
        required: false
      },
      {
        name: 'date',
        description: 'Event date/time (e.g. 2026-12-20 18:00 UTC)',
        type: 3,
        required: false
      },
      {
        name: 'location',
        description: 'Location or Voice/Meeting link',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'discover',
    description: 'Open Discover & Play: daily check-in, mini quest, challenges, badges & QOTD'
  },
  {
    name: 'checkin',
    description: 'Record your optional daily check-in and view your streak',
    options: [
      {
        name: 'note',
        description: 'Optional focus or check-in note for today',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'qotd',
    description: 'View or answer today’s Question of the Day',
    options: [
      {
        name: 'answer',
        description: 'Your answer (omit to view QOTD or open answer modal)',
        type: 3,
        required: false
      }
    ]
  },
  {
    name: 'kudos',
    description: 'Send appreciation linked to a real contribution, task, offer, or outcome'
  },
  {
    name: 'leaderboard',
    description: 'View weekly opt-in leaderboard weighted by verified outcomes'
  },
  {
    name: 'community',
    description: 'View linked community overview and public shareable link'
  },
  {
    name: 'profile',
    description: 'View your Member Passport, Achievement Card, and Weekly Recap links'
  },
  {
    name: 'request',
    description: 'Create a structured help request (opens form or submits directly)',
    options: [
      { type: 3, name: 'title', description: 'Short request title', required: false },
      { type: 3, name: 'description', description: 'What help you need', required: false }
    ]
  },
  {
    name: 'offer',
    description: 'Browse open requests and offer help'
  },
  {
    name: 'contribute',
    description: 'Submit verified contribution evidence (opens form or submits directly)',
    options: [
      { type: 3, name: 'title', description: 'Contribution title', required: false },
      { type: 3, name: 'description', description: 'What you delivered', required: false },
      { type: 3, name: 'evidence_url', description: 'HTTPS link to proof', required: false }
    ]
  },
  {
    name: 'status',
    description: 'Check Community OS Gateway and sync status'
  }
];

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const db = getDatabase();
    const isAdminForCommunity = (communityId: string) =>
      ['platform_admin', 'community_owner'].includes(authUser.platformRole) ||
      ['platform_admin', 'community_owner', 'admin'].includes(getUserRoleInCommunity(authUser.id, communityId));

    const ownsAny = db.communities.some((c) => isAdminForCommunity(c.id));
    if (!ownsAny && !['platform_admin', 'community_owner'].includes(authUser.platformRole)) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: requires community owner or platform admin role' },
        { status: 403 }
      );
    }

    const token = (env.DISCORD_BOT_TOKEN || '').trim();
    const appId = (env.DISCORD_APPLICATION_ID || '').trim();

    if (!token || !appId) {
      return NextResponse.json(
        {
          success: false,
          error: 'DISCORD_BOT_TOKEN or DISCORD_APPLICATION_ID is not configured in server environment.'
        },
        { status: 400 }
      );
    }

    const body = ((await req.json().catch(() => ({}))) || {}) as {
      guildId?: string;
      communityId?: string;
    };

    const cleanGuildId = String(body.guildId || '').trim();
    const isPlatformAdmin = authUser.platformRole === 'platform_admin';
    if (body.communityId) {
      const targetComm = db.communities.find((c) => c.id === body.communityId);
      if (!targetComm) {
        return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
      }
      if (!isAdminForCommunity(targetComm.id)) {
        return NextResponse.json({ success: false, error: 'Owner or admin role required for this community' }, { status: 403 });
      }
      if (cleanGuildId && !isPlatformAdmin) {
        const linkedToComm =
          targetComm.discordConfig?.serverId === cleanGuildId ||
          (targetComm.connectedDiscordServers || []).some((s) => s.serverId === cleanGuildId);
        if (!linkedToComm) {
          return NextResponse.json(
            { success: false, error: 'Selected Discord guild is not connected to this community' },
            { status: 403 }
          );
        }
      }
    } else if (cleanGuildId) {
      const guildComms = db.communities.filter(
        (c) =>
          c.discordConfig?.serverId === cleanGuildId ||
          (c.connectedDiscordServers || []).some((s) => s.serverId === cleanGuildId)
      );
      if (!isPlatformAdmin && (guildComms.length === 0 || !guildComms.some((c) => isAdminForCommunity(c.id)))) {
        return NextResponse.json(
          { success: false, error: 'Owner or admin role required for this connected Discord server' },
          { status: 403 }
        );
      }
    } else if (!isPlatformAdmin) {
      return NextResponse.json(
        { success: false, error: 'Specify a connected communityId/guildId; global command overwrite requires platform admin' },
        { status: 403 }
      );
    }

    const commands = DISCORD_SLASH_COMMANDS;
    const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
    const discordUrl = cleanGuildId
      ? `${dcBase}/applications/${appId}/guilds/${encodeURIComponent(cleanGuildId)}/commands`
      : `${dcBase}/applications/${appId}/commands`;

    const res = await fetch(discordUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'CommunityOS/1.0'
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(10000)
    });

    const data = (await res.json()) as any;
    if (!res.ok) {
      return NextResponse.json(
        {
          success: false,
          status: res.status,
          error: data.message || 'Discord API rejected command registration',
          details: data
        },
        { status: res.status }
      );
    }

    const registeredCount = Array.isArray(data) ? data.length : commands.length;
    const nowIso = new Date().toISOString();
    const targetCommunities = (body.communityId
      ? db.communities.filter((c) => c.id === body.communityId)
      : cleanGuildId
        ? db.communities.filter((c) => c.discordConfig?.serverId === cleanGuildId)
        : db.communities.filter((c) => c.discordConfig?.connected)
    ).filter((c) => isAdminForCommunity(c.id));

    for (const comm of targetCommunities) {
      comm.discordConfig.slashCommandsRegistered = registeredCount;
      comm.discordConfig.lastChecked = nowIso;
      if (comm.discordConfig.readiness) {
        comm.discordConfig.readiness.webhookActive = Boolean(env.DISCORD_PUBLIC_KEY);
      }
    }
    saveDatabase(db);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      scope: cleanGuildId ? `guild:${cleanGuildId}` : 'global',
      message: `Successfully registered ${registeredCount} slash commands with Discord API.`,
      registeredCount,
      commands: data
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
