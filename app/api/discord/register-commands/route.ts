import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { getRuntimeEnv } from '@/lib/env';

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const db = getDatabase();
    const ownsAny = db.communities.some((c) => c.ownerId === authUser.id);
    if (!ownsAny && !['platform_admin', 'community_owner', 'admin'].includes(authUser.platformRole)) {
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

    const commands = [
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
        description: 'View upcoming community events and toggle RSVP'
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
        name: 'status',
        description: 'Check Community OS Gateway and sync status'
      }
    ];

    const cleanGuildId = String(body.guildId || '').trim();
    const discordUrl = cleanGuildId
      ? `https://discord.com/api/v10/applications/${appId}/guilds/${encodeURIComponent(cleanGuildId)}/commands`
      : `https://discord.com/api/v10/applications/${appId}/commands`;

    const res = await fetch(discordUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'CommunityOS/1.0 (https://community-outcome.ghazghazibahaeddin.workers.dev)'
      },
      body: JSON.stringify(commands)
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
    const targetCommunities = body.communityId
      ? db.communities.filter((c) => c.id === body.communityId)
      : cleanGuildId
        ? db.communities.filter((c) => c.discordConfig?.serverId === cleanGuildId)
        : db.communities.filter((c) => c.discordConfig?.connected);

    for (const comm of targetCommunities) {
      comm.discordConfig.slashCommandsRegistered = registeredCount;
      comm.discordConfig.lastChecked = nowIso;
      if (comm.discordConfig.readiness) {
        comm.discordConfig.readiness.webhookActive = Boolean(env.DISCORD_PUBLIC_KEY);
      }
    }
    await persistDatabaseNow(env);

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
