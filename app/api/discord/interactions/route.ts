// Community OS — Official Discord Interactions Endpoint (Ed25519 Verified, Modals, Select Menus, Strict Tenant Isolation)
import { NextRequest, NextResponse } from 'next/server';
import { verifyKey, InteractionType, InteractionResponseType } from 'discord-interactions';
import {
  dbOperations,
  ensureDatabaseHydrated,
  getCommunityHubSlug,
  getDatabase,
  persistDatabaseNow
} from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import {
  buildDiscordHubMessage,
  claimBotTask,
  decideBotOffer,
  findCommunityForExternalChat,
  getUserCommunitiesForBot,
  isBotServiceEnabled,
  resolveCommunityAccessForBot,
  resolveLinkedBotUser,
  reviewBotContribution,
  submitBotContribution,
  submitBotHelpRequest,
  submitBotOfferForRequest,
  submitBotTaskEvidence,
  toggleBotEventRsvp,
  volunteerBotTask
} from '@/lib/services/botDomainService';
import { Community, NeedSignalRequest, User } from '@/lib/types';
import {
  isExternalConnectionPausedForCommunity,
  MEMBER_CAPACITY_MESSAGE,
  trackMonthlyActiveMemberForCommunity
} from '@/lib/services/subscriptionService';

function hexToUint8Array(hex: string): Uint8Array {
  const clean = hex.trim();
  const length = clean.length;
  const bytes = new Uint8Array(length / 2);
  for (let i = 0; i < length; i += 2) {
    bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
  }
  return bytes;
}

function shortLabel(val: string, maxLen = 40): string {
  const s = String(val || '').trim();
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1)}…`;
}

function buildSafeUrlButton(label: string, url: string, fallbackCustomId = 'menu_hub') {
  if (typeof url === 'string' && url.startsWith('https://')) {
    return { type: 2, style: 5, label: shortLabel(label, 40), url };
  }
  return { type: 2, style: 2, label: shortLabel(label, 40), custom_id: fallbackCustomId };
}

function extractModalField(interaction: any, customId: string): string {
  const rows: any[] = Array.isArray(interaction?.data?.components) ? interaction.data.components : [];
  for (const row of rows) {
    // Support standard ActionRow (type 1) and Label wrapper (type 18)
    if (row?.component && row.component.custom_id === customId) {
      return String(row.component.value ?? '').trim();
    }
    const inner: any[] = Array.isArray(row?.components) ? row.components : [];
    for (const item of inner) {
      if (item?.custom_id === customId) {
        return String(item.value ?? '').trim();
      }
    }
  }
  return '';
}

async function sendDiscordFollowUp(
  appId: string,
  interactionToken: string,
  payload: Record<string, any>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(
      `https://discord.com/api/v10/webhooks/${encodeURIComponent(appId)}/${encodeURIComponent(interactionToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, error: `HTTP ${res.status}: ${txt.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Follow-up failed' };
  }
}

async function verifyDiscordSignature(
  rawBody: string,
  signature: string | null,
  timestamp: string | null,
  publicKeyHex: string
): Promise<boolean> {
  if (!signature || !timestamp || !publicKeyHex) return false;
  try {
    const tsNum = Number(timestamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
      return false;
    }

    const cleanKeyHex = publicKeyHex.trim();
    const cleanSigHex = signature.trim();
    if (cleanKeyHex.length !== 64 || cleanSigHex.length !== 128) {
      return false;
    }

    try {
      const ok = await verifyKey(rawBody, cleanSigHex, timestamp, cleanKeyHex);
      if (ok) return true;
    } catch {
      // Fallback to native Web Crypto
    }

    if (typeof globalThis.crypto?.subtle?.importKey === 'function') {
      try {
        const keyBytes = hexToUint8Array(cleanKeyHex);
        const sigBytes = hexToUint8Array(cleanSigHex);
        const msgBytes = new TextEncoder().encode(timestamp + rawBody);
        const key = await globalThis.crypto.subtle.importKey(
          'raw',
          keyBytes as any,
          { name: 'Ed25519' },
          false,
          ['verify']
        );
        return await globalThis.crypto.subtle.verify({ name: 'Ed25519' }, key, sigBytes as any, msgBytes as any);
      } catch {
        return false;
      }
    }

    return false;
  } catch {
    return false;
  }
}

function buildUnlinkedProfileResponse(appUrl: string, featureLabel?: string) {
  const oauthConnectUrl = `${appUrl}/api/discord/connect?mode=user&redirect=true`;
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `🔒 Link Your Community OS Profile${featureLabel ? ` (${featureLabel})` : ''}`,
          description:
            `Your Discord ID is not linked to a verified Community OS account yet.\n\n` +
            `**Option 1:** Tap **Sign In & Link Discord** below.\n` +
            `**Option 2:** Generate an \`OS-XXXX\` code in Member Space and run \`/connect code:OS-XXXX\`.`,
          color: 0xf59e0b
        }
      ],
      components: [
        {
          type: 1,
          components: [buildSafeUrlButton('⚡ Sign In & Link Discord', oauthConnectUrl)]
        }
      ],
      flags: 64
    }
  };
}

function buildHubPayload(community: Community, linkedUser: User | null, appUrl: string) {
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: buildDiscordHubMessage(community, linkedUser, appUrl)
  };
}

function buildRequestsPayload(community: Community, appUrl: string) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const openRequests = db.requests
    .filter((r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status))
    .slice(0, 6);

  const fields = openRequests.map((r) => ({
    name: `🆘 ${r.title} (${r.priority.toUpperCase()})`,
    value: `Status: \`${r.status}\` • Offers: ${db.offers.filter((o) => o.requestId === r.id).length}`,
    inline: false
  }));

  const components: any[] = [];
  if (openRequests.length > 0) {
    components.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'select_request_help',
          placeholder: 'Select a request to offer help...',
          options: openRequests.map((r) => ({
            label: shortLabel(r.title, 80),
            value: r.id,
            description: `Priority: ${r.priority.toUpperCase()} • ${r.status}`
          }))
        }
      ]
    });
  }
  components.push({
    type: 1,
    components: [
      { type: 2, style: 1, label: '➕ New Help Request', custom_id: 'menu_open_help_modal' },
      { type: 2, style: 2, label: '📜 My Status', custom_id: 'menu_mycontributions' },
      buildSafeUrlButton('🌐 Web Requests', hubLink)
    ]
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `🆘 ${community.name} — NeedSignal Requests`,
          description:
            openRequests.length > 0
              ? 'Select any request below to submit a helper proposal, or create a new request:'
              : 'No active open help requests right now. Click **New Help Request** to create one.',
          color: 0x3b82f6,
          fields
        }
      ],
      components
    }
  };
}

function buildOfferHelpPickerPayload(community: Community, appUrl: string) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const openRequests = db.requests
    .filter((r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status))
    .slice(0, 6);

  if (openRequests.length === 0) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: 'ℹ️ No open help requests need assistance in this community right now.',
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 1, label: '➕ Create Help Request', custom_id: 'menu_open_help_modal' },
              buildSafeUrlButton('🌐 Open Web Hub', hubLink)
            ]
          }
        ],
        flags: 64
      }
    };
  }

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `🤝 Offer Help in ${community.name}`,
          description: 'Choose an active request from the selector below to send your helper proposal via modal:',
          color: 0x10b981,
          fields: openRequests.map((r) => ({
            name: shortLabel(r.title, 80),
            value: `Priority: \`${r.priority.toUpperCase()}\` • Current offers: ${db.offers.filter((o) => o.requestId === r.id).length}`,
            inline: false
          }))
        }
      ],
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: 'select_request_help',
              placeholder: 'Pick a request to submit your offer...',
              options: openRequests.map((r) => ({
                label: shortLabel(r.title, 80),
                value: r.id,
                description: `Priority: ${r.priority.toUpperCase()} • ${r.status}`
              }))
            }
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildMyTasksPayload(community: Community, linkedUser: User) {
  const db = getDatabase();
  const myTasks = db.tasks.filter(
    (t) => t.assigneeId === linkedUser.id && t.communityId === community.id && t.status !== 'completed'
  );
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `🎯 My Active Tasks — ${community.name}`,
          description:
            myTasks.length > 0
              ? myTasks.slice(0, 6).map((t, i) => `${i + 1}. **${t.title}** (\`${t.status}\`)`).join('\n')
              : 'You have no active assigned tasks in this community. Browse `/tasks` to volunteer or claim one.',
          color: 0x10b981
        }
      ],
      components: [
        ...(myTasks.length > 0
          ? [
              {
                type: 1,
                components: myTasks.slice(0, 3).map((t) => ({
                  type: 2,
                  style: 3,
                  label: shortLabel(`Evidence: ${t.title}`, 34),
                  custom_id: `open_evidence_modal:${t.id}`
                }))
              }
            ]
          : []),
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: '📜 My Contributions & Offers', custom_id: 'menu_mycontributions' },
            { type: 2, style: 1, label: '📋 Browse Open Tasks', custom_id: 'menu_tasks' }
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildPassportPayload(community: Community, linkedUser: User, appUrl: string) {
  const db = getDatabase();
  const verifiedCount = db.contributions.filter(
    (c) => c.memberId === linkedUser.id && c.reviewStatus === 'verified'
  ).length;
  const communityVerified = db.contributions.filter(
    (c) => c.memberId === linkedUser.id && c.communityId === community.id && c.reviewStatus === 'verified'
  ).length;
  const skillsList = (linkedUser.passport?.skills || [])
    .slice(0, 6)
    .map((s) => `${s.verified ? '✅' : '▫️'} ${s.name}`)
    .join('\n');
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `🎖️ Member Passport — ${linkedUser.name}`,
          description: linkedUser.passport?.biography || linkedUser.bio || 'Verified Community OS Member',
          color: 0x6366f1,
          fields: [
            { name: 'Total Verified Outcomes', value: String(verifiedCount), inline: true },
            { name: `In ${community.name}`, value: String(communityVerified), inline: true },
            { name: 'Skills', value: skillsList || 'None listed', inline: false }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: '📜 Track My Activity', custom_id: 'menu_mycontributions' },
            buildSafeUrlButton('🌐 Open Full Passport', `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildMyContributionsPayload(community: Community, linkedUser: User) {
  const db = getDatabase();
  const myRequests = db.requests
    .filter((r) => r.communityId === community.id && r.creatorId === linkedUser.id)
    .slice(0, 4);
  const myOffers = db.offers
    .filter((o) => o.communityId === community.id && o.memberId === linkedUser.id)
    .slice(0, 4);
  const myContribs = db.contributions
    .filter((c) => c.communityId === community.id && c.memberId === linkedUser.id)
    .slice(0, 5);

  const reqLines =
    myRequests.length > 0
      ? myRequests.map((r) => `• **${r.title}** — \`${r.status}\``).join('\n')
      : '_No requests submitted yet._';
  const offerLines =
    myOffers.length > 0
      ? myOffers
          .map((o) => {
            const reqTitle = db.requests.find((r) => r.id === o.requestId)?.title || o.requestId;
            return `• Offer for **${shortLabel(reqTitle, 38)}** — \`${o.status}\``;
          })
          .join('\n')
      : '_No helper offers submitted yet._';
  const contribLines =
    myContribs.length > 0
      ? myContribs
          .map(
            (c) =>
              `• **${c.title}** — \`${c.reviewStatus}\`${c.decisionReason ? ` ("${shortLabel(c.decisionReason, 60)}")` : ''}`
          )
          .join('\n')
      : '_No contributions logged yet._';

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `📜 My Activity & Status — ${community.name}`,
          description: `Live private status tracker for **${linkedUser.name}**`,
          color: 0x3b82f6,
          fields: [
            { name: '🆘 My Requests', value: reqLines, inline: false },
            { name: '🤝 My Offers', value: offerLines, inline: false },
            { name: '📦 My Contributions', value: contribLines, inline: false }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: '📤 Log Contribution', custom_id: 'menu_open_contrib_modal' },
            { type: 2, style: 1, label: '🎯 My Tasks', custom_id: 'menu_mytasks' }
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildPollsPayload(community: Community, linkedUser: User | null, appUrl: string) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const activePolls = db.polls.filter((p) => p.communityId === community.id && p.status === 'open').slice(0, 2);

  if (activePolls.length === 0) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        embeds: [
          {
            title: `🗳️ ${community.name} — Polls & Decisions`,
            description: 'There are no open polls right now. Check upcoming events or open the Web Hub.',
            color: 0x8b5cf6
          }
        ],
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 2, label: '📅 Back to Events', custom_id: 'menu_events' },
              buildSafeUrlButton('🌐 Open Web Polls', hubLink)
            ]
          }
        ],
        flags: 64
      }
    };
  }

  const fields = activePolls.map((p) => {
    const summary = p.alternatives
      .map((a) => {
        const voted = linkedUser ? a.votes.includes(linkedUser.id) : false;
        return `${voted ? '✅' : '▫️'} **${a.text}** (${a.votes.length} votes)`;
      })
      .join('\n');
    return { name: `📊 ${p.question}`, value: summary, inline: false };
  });

  const voteRows = activePolls.map((p) => ({
    type: 1,
    components: p.alternatives.slice(0, 4).map((a) => {
      const voted = linkedUser ? a.votes.includes(linkedUser.id) : false;
      return {
        type: 2,
        style: voted ? 3 : 1,
        label: shortLabel(`${voted ? '✓ ' : ''}${a.text} (${a.votes.length})`, 40),
        custom_id: `vote_poll:${p.id}:${a.id}`
      };
    })
  }));

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `🗳️ ${community.name} — Active Polls & Decisions`,
          description: 'Tap an option button below to cast or switch your vote:',
          color: 0x8b5cf6,
          fields
        }
      ],
      components: [
        ...voteRows,
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: '📅 Events', custom_id: 'menu_events' },
            buildSafeUrlButton('🌐 Open Web Polls', hubLink)
          ]
        }
      ]
    }
  };
}

function buildTasksPayload(community: Community, appUrl: string) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const tasks = db.tasks.filter((t) => t.communityId === community.id && t.status !== 'completed').slice(0, 6);

  const fields = tasks.map((t) => {
    const assignee = t.assigneeId ? db.users.find((u) => u.id === t.assigneeId)?.name || 'Assigned' : 'Unclaimed';
    return {
      name: `📌 ${t.title}`,
      value: `Status: \`${t.status}\` • Owner: ${assignee}`,
      inline: false
    };
  });

  const components: any[] = [];
  if (tasks.length > 0) {
    components.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'select_task_detail',
          placeholder: 'Inspect a task (Volunteer, Submit Evidence, View Status)...',
          options: tasks.map((t) => ({
            label: shortLabel(t.title, 80),
            value: t.id,
            description: `Status: ${t.status}`
          }))
        }
      ]
    });
  }
  components.push({
    type: 1,
    components: [
      { type: 2, style: 3, label: '📤 Log Standalone Contribution', custom_id: 'menu_open_contrib_modal' },
      buildSafeUrlButton('🌐 Web Tasks', hubLink)
    ]
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `📋 ${community.name} — QuestLoop Tasks`,
          description:
            tasks.length > 0
              ? 'Choose a task from the dropdown to view full details, volunteer, submit evidence, or inspect status:'
              : 'No active tasks in this community right now.',
          color: 0x10b981,
          fields
        }
      ],
      components
    }
  };
}

function buildTaskDetailPayload(community: Community, taskId: string, appUrl: string) {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === taskId && t.communityId === community.id);
  if (!task) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: '❌ Task not found in this community.', flags: 64 }
    };
  }
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const assignee = task.assigneeId ? db.users.find((u) => u.id === task.assigneeId)?.name || task.assigneeId : 'Unassigned';
  const contribCount = db.contributions.filter((c) => c.relatedTaskId === task.id).length;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `📌 ${task.title}`,
          description: task.description || 'No additional description.',
          color: 0x10b981,
          fields: [
            { name: 'Status', value: `\`${task.status}\``, inline: true },
            { name: 'Assignee', value: assignee, inline: true },
            { name: 'Submissions', value: String(contribCount), inline: true },
            { name: 'Expected Output', value: task.expectedOutput || 'Verifiable deliverable link', inline: false }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: '🙋 Volunteer / Claim', custom_id: `task_volunteer:${task.id}` },
            { type: 2, style: 3, label: '📤 Submit Evidence', custom_id: `open_evidence_modal:${task.id}` },
            { type: 2, style: 2, label: '📊 View Status', custom_id: `task_status:${task.id}` },
            buildSafeUrlButton('🌐 Web Hub', hubLink)
          ]
        }
      ]
    }
  };
}

function buildEventsPayload(community: Community, linkedUser: User | null, appUrl: string) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const events = db.events.filter((e) => e.communityId === community.id).slice(0, 4);

  const fields = events.map((e) => {
    const attending = linkedUser ? e.rsvps.some((r) => r.userId === linkedUser.id) : false;
    return {
      name: `📅 ${e.title}`,
      value: `${e.date.slice(0, 16).replace('T', ' ')} • ${e.location}\nRSVPs: **${e.rsvps.length}** ${attending ? '• ✅ Going' : ''}`,
      inline: false
    };
  });

  const buttons = events.map((e) => {
    const attending = linkedUser ? e.rsvps.some((r) => r.userId === linkedUser.id) : false;
    return {
      type: 2,
      style: attending ? 4 : 3,
      label: shortLabel(`${attending ? 'Cancel RSVP' : 'RSVP'}: ${e.title}`, 38),
      custom_id: `rsvp_event:${e.id}`
    };
  });

  const openPollsCount = db.polls.filter((p) => p.communityId === community.id && p.status === 'open').length;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `📅 ${community.name} — Community Events & Polls`,
          description:
            (events.length > 0 ? 'Click below to RSVP or withdraw:' : 'No scheduled events right now.') +
            (openPollsCount > 0 ? `\n\n🗳️ **${openPollsCount} open poll(s)** ready for your vote.` : ''),
          color: 0x8b5cf6,
          fields
        }
      ],
      components: [
        ...(buttons.length > 0 ? [{ type: 1, components: buttons }] : []),
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: `🗳️ Polls & Decisions (${openPollsCount})`, custom_id: 'menu_polls' },
            buildSafeUrlButton('🌐 Open Web Events', hubLink)
          ]
        }
      ]
    }
  };
}

function buildCommunityInfoPayload(community: Community, appUrl: string) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const membersCount = db.memberships.filter((m) => m.communityId === community.id).length;
  const verifiedOutcomes = db.contributions.filter(
    (c) => c.communityId === community.id && c.reviewStatus === 'verified'
  ).length;
  const rules = (community.rules || []).slice(0, 5).map((r, i) => `${i + 1}. ${r}`).join('\n');

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `ℹ️ ${community.name}`,
          description: community.description || 'Community OS Workspace',
          color: 0x3b82f6,
          fields: [
            { name: 'Category', value: community.category, inline: true },
            { name: 'Members', value: String(membersCount), inline: true },
            { name: 'Verified Outcomes', value: String(verifiedOutcomes), inline: true },
            ...(rules ? [{ name: 'Community Rules', value: rules, inline: false }] : [])
          ]
        }
      ],
      components: [{ type: 1, components: [buildSafeUrlButton('🌐 Open Web Hub', hubLink)] }]
    }
  };
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const startedAt = Date.now();
  let dedupeKey: string | null = null;

  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-signature-ed25519');
    const timestamp = req.headers.get('x-signature-timestamp');
    const publicKey = (env.DISCORD_PUBLIC_KEY || process.env.DISCORD_PUBLIC_KEY || '').trim();

    if (!publicKey) {
      return new NextResponse('DISCORD_PUBLIC_KEY not configured', { status: 401 });
    }
    if (!signature || !timestamp) {
      return new NextResponse('Invalid request signature', { status: 401 });
    }
    const isValid = await verifyDiscordSignature(rawBody, signature, timestamp, publicKey);
    if (!isValid) {
      return new NextResponse('Invalid request signature', { status: 401 });
    }

    let interaction: any;
    try {
      interaction = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Malformed JSON payload' }, { status: 400 });
    }

    // 1. Discord Endpoint Verification PING
    if (interaction.type === InteractionType.PING) {
      return NextResponse.json({ type: InteractionResponseType.PONG });
    }

    await ensureDatabaseHydrated(env);
    const db = getDatabase();

    if (interaction.id) {
      dedupeKey = `dc_${interaction.id}`;
      const accepted = await dbOperations.recordWebhookInteractionIdAsync(dedupeKey, 'discord', env);
      if (!accepted) {
        return NextResponse.json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: 'Duplicate interaction ignored.', flags: 64 }
        });
      }
    }

    const finalizeAndRespond = async (responsePayload: any, logMeta?: {
      communityId?: string;
      userId?: string;
      discordUserId?: string;
      type: 'command' | 'callback' | 'modal' | 'select';
      actionName: string;
      status?: 'ok' | 'rejected' | 'error';
      errorMessage?: string;
    }) => {
      if (logMeta) {
        dbOperations.addBotInteractionLog({
          platform: 'discord',
          communityId: logMeta.communityId,
          externalUserId: logMeta.discordUserId,
          userId: logMeta.userId,
          chatId: interaction.channel_id ? String(interaction.channel_id) : undefined,
          interactionType: logMeta.type,
          actionName: logMeta.actionName,
          status: logMeta.status || 'ok',
          errorMessage: logMeta.errorMessage,
          latencyMs: Date.now() - startedAt
        });
      }
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        if (dedupeKey) {
          await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env);
        }
        return NextResponse.json({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: '❌ Temporary database sync error prevented saving your action. Please try again.',
            flags: 64
          }
        });
      }
      return NextResponse.json(responsePayload);
    };

    const guildId = String(interaction.guild_id || interaction.guild?.id || '').trim();
    const discordUser = interaction.member?.user || interaction.user || {};
    const discordUserId = String(discordUser.id || '').trim();
    const discordUsername =
      discordUser.username && discordUser.discriminator && discordUser.discriminator !== '0'
        ? `${discordUser.username}#${discordUser.discriminator}`
        : String(discordUser.username || 'discord_user');
    const appUrl = getVerifiedAppUrl(env);

    // Multi-Tenant Guild Isolation (ZERO fallback to comm_devforge)
    const matchedByGuild = guildId ? findCommunityForExternalChat(db, 'discord', guildId) : null;
    if (guildId && !matchedByGuild) {
      return finalizeAndRespond(
        {
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content:
              `⛔ **Discord Server Not Linked**\n` +
              `Guild ID \`${guildId}\` is not connected to a Community OS workspace.\n` +
              `An administrator must link this server in **Owner Workspace → Connections** (${appUrl}).`,
            flags: 64
          }
        },
        {
          discordUserId,
          type: 'command',
          actionName: interaction.data?.name || interaction.data?.custom_id || 'guild_blocked',
          status: 'rejected',
          errorMessage: 'Unlinked Discord guild'
        }
      );
    }

    const linkedUser = resolveLinkedBotUser(db, 'discord', discordUserId);
    const community: Community | null = matchedByGuild
      ? matchedByGuild
      : linkedUser
        ? getUserCommunitiesForBot(db, linkedUser.id)[0] || null
        : null;

    const isPausedCheckExempt =
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      ['help', 'status'].includes(String(interaction.data?.name || '').toLowerCase());

    if (
      guildId &&
      community &&
      !isPausedCheckExempt &&
      isExternalConnectionPausedForCommunity(community.id, 'discord', guildId)
    ) {
      return finalizeAndRespond(
        {
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: '⏸️ This Discord server connection is currently paused by the workspace active connection settings.',
            flags: 64
          }
        },
        {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interaction.type === InteractionType.MODAL_SUBMIT ? 'modal' : 'command',
          actionName: interaction.data?.name || interaction.data?.custom_id || 'paused_connection',
          status: 'rejected',
          errorMessage: 'Paused Discord server connection'
        }
      );
    }

    // 2. APPLICATION_COMMAND (Slash Commands)
    if (interaction.type === InteractionType.APPLICATION_COMMAND) {
      const cmdName = String(interaction.data?.name || '').toLowerCase();
      const options: Record<string, any> = {};
      if (Array.isArray(interaction.data?.options)) {
        for (const opt of interaction.data.options) {
          options[opt.name] = opt.value;
        }
      }

      if (cmdName === 'help') {
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [
                {
                  title: `🤖 Community OS Bot Commands${community ? ` (${community.name})` : ''}`,
                  description:
                    '• `/hub` — Community dashboard summary & buttons\n' +
                    '• `/requests` — Browse open requests & offer help\n' +
                    '• `/help-request` — Create a help request (modal or inline)\n' +
                    '• `/tasks` — Inspect open tasks, volunteer & submit evidence\n' +
                    '• `/mytasks` — Private ephemeral list of your tasks\n' +
                    '• `/passport` — Private ephemeral Member Passport card\n' +
                    '• `/contribution` — Submit deliverable evidence\n' +
                    '• `/events` — View upcoming events & RSVP\n' +
                    '• `/info` — Community overview & rules\n' +
                    '• `/connect` — Link your Discord profile to Community OS\n' +
                    '• `/status` — Bot & sync diagnostics',
                  color: 0x3b82f6
                }
              ],
              flags: 64
            }
          },
          { communityId: community?.id, userId: linkedUser?.id, discordUserId, type: 'command', actionName: '/help' }
        );
      }

      if (cmdName === 'connect') {
        const codeArg = String(options.code || '').trim();
        if (codeArg) {
          const verifyRes = dbOperations.verifyIdentityChallenge(codeArg, discordUserId, discordUsername);
          if (!verifyRes.success || !verifyRes.user) {
            return finalizeAndRespond(
              {
                type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
                data: { content: `❌ **Verification Failed:** ${verifyRes.message}`, flags: 64 }
              },
              {
                communityId: community?.id,
                discordUserId,
                type: 'command',
                actionName: '/connect',
                status: 'rejected',
                errorMessage: verifyRes.message
              }
            );
          }
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: `✅ **Discord Account Linked!** Profile **${verifyRes.user.name}** is now synced with Discord ID \`${discordUserId}\`.`,
                flags: 64
              }
            },
            { communityId: community?.id, userId: verifyRes.user.id, discordUserId, type: 'command', actionName: '/connect' }
          );
        }

        if (linkedUser) {
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: `✅ Your Discord (<@${discordUserId}>) is already linked to **${linkedUser.name}**.`,
                flags: 64
              }
            },
            { communityId: community?.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/connect' }
          );
        }
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, 'Connect'), {
          communityId: community?.id,
          discordUserId,
          type: 'command',
          actionName: '/connect'
        });
      }

      if (cmdName === 'status') {
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [
                {
                  title: '🟢 Community OS Discord Gateway Status',
                  fields: [
                    { name: 'Active Community', value: community ? `${community.name} (\`${community.id}\`)` : 'Not linked', inline: true },
                    { name: 'Profile', value: linkedUser ? `✅ ${linkedUser.name}` : '⚠️ Not linked (`/connect`)', inline: true },
                    { name: 'Hub URL', value: community ? `${appUrl}/l/${getCommunityHubSlug(community, db.links)}` : appUrl, inline: false }
                  ],
                  color: 0x10b981
                }
              ],
              flags: 64
            }
          },
          { communityId: community?.id, userId: linkedUser?.id, discordUserId, type: 'command', actionName: '/status' }
        );
      }

      // Require community & linked profile checks cleanly
      if (!linkedUser && !['hub', 'requests', 'tasks', 'events', 'info'].includes(cmdName)) {
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, `/${cmdName}`), {
          communityId: community?.id,
          discordUserId,
          type: 'command',
          actionName: `/${cmdName}`,
          status: 'rejected',
          errorMessage: 'Unlinked Discord user'
        });
      }

      if (!community) {
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: linkedUser
                ? `⚠️ You are not a member of any Community OS community yet. Open ${appUrl} to join or create one.`
                : `🔒 Link your Community OS profile first via \`/connect\`.`,
              flags: 64
            }
          },
          { userId: linkedUser?.id, discordUserId, type: 'command', actionName: `/${cmdName}`, status: 'rejected' }
        );
      }

      if (['hub', 'help-request', 'contribution'].includes(cmdName)) {
        const mamCmd = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          userId: linkedUser?.id,
          platform: 'discord',
          externalUserId: discordUserId,
          explicitEnv: env
        });
        if (!mamCmd.allowed) {
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: { content: `⚠️ ${mamCmd.memberMessage || MEMBER_CAPACITY_MESSAGE}`, flags: 64 }
            },
            {
              communityId: community.id,
              userId: linkedUser?.id,
              discordUserId,
              type: 'command',
              actionName: `/${cmdName}`,
              status: 'rejected',
              errorMessage: 'Workspace MAM capacity reached'
            }
          );
        }
      }

      if (linkedUser) {
        const access = resolveCommunityAccessForBot(db, linkedUser, community, {
          autoJoinIfExternalGroup: Boolean(guildId),
          platform: 'discord'
        });
        if (!access.ok) {
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: { content: `⛔ ${access.error}`, flags: 64 }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: `/${cmdName}`, status: 'rejected', errorMessage: access.error }
          );
        }
      }

      if (cmdName === 'hub') {
        return finalizeAndRespond(buildHubPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/hub'
        });
      }

      if (cmdName === 'requests') {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildRequestsPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/requests'
        });
      }

      if (cmdName === 'tasks') {
        if (!isBotServiceEnabled(community, 'discord', 'tasks')) {
          return finalizeAndRespond({ type: 4, data: { content: '⚠️ Tasks are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildTasksPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/tasks'
        });
      }

      if (cmdName === 'events') {
        if (!isBotServiceEnabled(community, 'discord', 'events')) {
          return finalizeAndRespond({ type: 4, data: { content: '⚠️ Events are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildEventsPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/events'
        });
      }

      if (cmdName === 'info') {
        return finalizeAndRespond(buildCommunityInfoPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/info'
        });
      }

      if (cmdName === 'mytasks' && linkedUser) {
        return finalizeAndRespond(buildMyTasksPayload(community, linkedUser), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/mytasks'
        });
      }

      if (cmdName === 'passport' && linkedUser) {
        return finalizeAndRespond(buildPassportPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/passport'
        });
      }

      if (cmdName === 'help-request' && linkedUser) {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        const title = String(options.title || '').trim();
        if (!title) {
          // Open Interactive Discord Modal
          return finalizeAndRespond(
            {
              type: 9,
              data: {
                custom_id: 'modal_help_request',
                title: 'New NeedSignal Help Request',
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'title',
                        label: 'Request Title',
                        style: 1,
                        min_length: 4,
                        max_length: 120,
                        required: true,
                        placeholder: 'e.g., Audit webhook retry queue'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'description',
                        label: 'Detailed Description',
                        style: 2,
                        min_length: 8,
                        max_length: 1200,
                        required: true,
                        placeholder: 'Describe context, scope, and expected deliverables...'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'skills',
                        label: 'Skills Needed (comma-separated)',
                        style: 1,
                        required: false,
                        placeholder: 'TypeScript, PostgreSQL'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'priority',
                        label: 'Priority (low / medium / high / urgent)',
                        style: 1,
                        required: false,
                        value: 'medium'
                      }
                    ]
                  }
                ]
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/help-request:modal' }
          );
        }

        const priRaw = String(options.priority || 'medium').toLowerCase();
        const priority = (['low', 'medium', 'high', 'urgent'].includes(priRaw) ? priRaw : 'medium') as NeedSignalRequest['priority'];
        const res = await submitBotHelpRequest({
          community,
          actor: linkedUser,
          title,
          description: String(options.description || `${title} — requested via Discord`),
          skills: [],
          priority,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [
                {
                  title: `✅ Help Request Published: ${res.request.title}`,
                  description: `Priority: \`${res.request.priority.toUpperCase()}\` • Synced to ${community.name} Web Hub.`,
                  color: 0x10b981
                }
              ],
              components: [
                {
                  type: 1,
                  components: [{ type: 2, style: 1, label: '🤝 Offer Help', custom_id: `offer_req:${res.request.id}` }]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/help-request' }
        );
      }

      if (cmdName === 'contribution' && linkedUser) {
        if (!isBotServiceEnabled(community, 'discord', 'contributions')) {
          return finalizeAndRespond({ type: 4, data: { content: '⚠️ Contributions are disabled in Discord bot settings.', flags: 64 } });
        }
        const evidenceUrl = String(options.evidence_url || '').trim();
        const taskId = String(options.task_id || '').trim();
        const notes = String(options.notes || '').trim();
        if (!evidenceUrl) {
          return finalizeAndRespond(
            {
              type: 9,
              data: {
                custom_id: taskId ? `modal_evidence:${taskId}` : 'modal_contribution_custom',
                title: taskId ? 'Submit Task Evidence' : 'Submit Community Contribution',
                components: [
                  ...(!taskId
                    ? [
                        {
                          type: 1,
                          components: [
                            {
                              type: 4,
                              custom_id: 'title',
                              label: 'Contribution Title',
                              style: 1,
                              min_length: 4,
                              max_length: 120,
                              required: true,
                              placeholder: 'e.g., Deployed Discord Bot Health Check'
                            }
                          ]
                        }
                      ]
                    : []),
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'evidence_url',
                        label: 'Public HTTPS Evidence URL',
                        style: 1,
                        required: true,
                        placeholder: 'https://github.com/org/repo/pull/42'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'notes',
                        label: 'Deliverable Summary',
                        style: 2,
                        required: false,
                        placeholder: 'Summary of work completed...'
                      }
                    ]
                  }
                ]
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/contribution:modal' }
          );
        }

        const res = await submitBotContribution({
          community,
          actor: linkedUser,
          title: notes || 'Deliverable submitted via Discord',
          description: notes || 'Deliverable submitted via Discord',
          evidenceUrl,
          relatedTaskId: taskId || undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [
                {
                  title: `✅ Contribution Logged: ${res.contribution.title}`,
                  description: `Status: \`pending\` • Evidence: ${evidenceUrl}`,
                  color: 0x10b981
                }
              ],
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '✅ Approve', custom_id: `review_contrib:verify:${res.contribution.id}` },
                    { type: 2, style: 1, label: '📝 Request Info', custom_id: `review_contrib:info:${res.contribution.id}` },
                    { type: 2, style: 4, label: '❌ Reject', custom_id: `review_contrib:reject:${res.contribution.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/contribution' }
        );
      }

      // Explicit Unknown Command Error (Never claim success for unsupported commands)
      return finalizeAndRespond(
        {
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: `❌ Unknown command \`/${cmdName}\`. Run \`/help\` to see supported Community OS commands.`,
            flags: 64
          }
        },
        {
          communityId: community?.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: `/${cmdName}`,
          status: 'rejected',
          errorMessage: 'Unknown command'
        }
      );
    }

    // 3. MESSAGE_COMPONENT (Buttons & String Select Menus)
    if (interaction.type === InteractionType.MESSAGE_COMPONENT) {
      const customId = String(interaction.data?.custom_id || '');
      const selectedValue = Array.isArray(interaction.data?.values) ? String(interaction.data.values[0] || '') : '';
      const componentType = Number(interaction.data?.component_type || 2);
      const interactionLogType = componentType === 3 ? 'select' : 'callback';

      if (!community) {
        return finalizeAndRespond(
          linkedUser ? { type: 4, data: { content: `Join a community at ${appUrl} first.`, flags: 64 } } : buildUnlinkedProfileResponse(appUrl),
          { userId: linkedUser?.id, discordUserId, type: interactionLogType, actionName: customId, status: 'rejected' }
        );
      }

      if (customId === 'menu_hub' || customId === 'btn_hub') {
        return finalizeAndRespond(buildHubPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }
      if (customId === 'menu_requests' || customId === 'btn_requests') {
        return finalizeAndRespond(buildRequestsPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }
      if (customId === 'menu_tasks' || customId === 'btn_tasks') {
        return finalizeAndRespond(buildTasksPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }
      if (customId === 'menu_events') {
        return finalizeAndRespond(buildEventsPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_events'
        });
      }
      if (customId === 'menu_polls') {
        return finalizeAndRespond(buildPollsPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_polls'
        });
      }
      if (customId === 'menu_info') {
        return finalizeAndRespond(buildCommunityInfoPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_info'
        });
      }

      // Select Menu: Task Detail
      if (customId === 'select_task_detail' && selectedValue) {
        return finalizeAndRespond(buildTaskDetailPayload(community, selectedValue, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'select',
          actionName: `select_task_detail:${selectedValue}`
        });
      }
      if (customId.startsWith('task_detail:')) {
        const tid = customId.slice('task_detail:'.length);
        return finalizeAndRespond(buildTaskDetailPayload(community, tid, appUrl), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'callback',
          actionName: customId
        });
      }

      if (customId.startsWith('task_status:')) {
        const tid = customId.slice('task_status:'.length);
        const task = db.tasks.find((t) => t.id === tid && t.communityId === community.id);
        if (!task) {
          return finalizeAndRespond({ type: 4, data: { content: '❌ Task not found in this community.', flags: 64 } });
        }
        const contrib = db.contributions.find((c) => c.relatedTaskId === task.id);
        const assignee = task.assigneeId ? db.users.find((u) => u.id === task.assigneeId)?.name || task.assigneeId : 'Unassigned';
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content:
                `📊 **Status — ${task.title}**\n` +
                `• **Task Status**: \`${task.status}\`\n` +
                `• **Assignee**: ${assignee}\n` +
                `• **Deliverable**: ${contrib ? `\`${contrib.reviewStatus}\` (${contrib.evidence[0]?.url || ''})` : 'None submitted yet'}`,
              flags: 64
            }
          },
          { communityId: community.id, userId: linkedUser?.id, discordUserId, type: 'callback', actionName: 'task_status' }
        );
      }

      // Authenticated Component Actions Below
      if (!linkedUser) {
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl), {
          communityId: community.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId,
          status: 'rejected',
          errorMessage: 'Unlinked Discord user'
        });
      }

      const isParticipationComponent =
        customId === 'menu_open_help_modal' ||
        customId === 'menu_open_contrib_modal' ||
        customId.startsWith('open_evidence_modal:') ||
        customId === 'select_request_help' ||
        customId.startsWith('offer_req:') ||
        customId.startsWith('open_offer_modal:') ||
        customId.startsWith('btn_offer_help:') ||
        customId.startsWith('task_volunteer:') ||
        customId.startsWith('claim_task:') ||
        customId.startsWith('btn_task_claim:') ||
        customId.startsWith('rsvp_event:') ||
        customId.startsWith('vote_poll:');

      if (isParticipationComponent) {
        const mamCompCheck = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          userId: linkedUser.id,
          platform: 'discord',
          externalUserId: discordUserId,
          explicitEnv: env
        });
        if (!mamCompCheck.allowed) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⚠️ ${mamCompCheck.memberMessage || MEMBER_CAPACITY_MESSAGE}`, flags: 64 } },
            {
              communityId: community.id,
              userId: linkedUser.id,
              discordUserId,
              type: interactionLogType,
              actionName: customId,
              status: 'rejected',
              errorMessage: 'Workspace MAM capacity reached'
            }
          );
        }
      }

      const access = resolveCommunityAccessForBot(db, linkedUser, community, {
        autoJoinIfExternalGroup: Boolean(guildId),
        platform: 'discord'
      });
      if (!access.ok) {
        return finalizeAndRespond({ type: 4, data: { content: `⛔ ${access.error}`, flags: 64 } });
      }

      // Member Private Views & Helper Flows
      if (customId === 'menu_offer_help') {
        return finalizeAndRespond(buildOfferHelpPickerPayload(community, appUrl), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_offer_help'
        });
      }

      if (customId === 'menu_mytasks' || customId === 'btn_mytasks') {
        return finalizeAndRespond(buildMyTasksPayload(community, linkedUser), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }

      if (customId === 'menu_passport' || customId === 'btn_passport') {
        return finalizeAndRespond(buildPassportPayload(community, linkedUser, appUrl), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }

      if (customId === 'menu_mycontributions') {
        return finalizeAndRespond(buildMyContributionsPayload(community, linkedUser), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_mycontributions'
        });
      }

      // Modal Launch Buttons
      if (customId === 'menu_open_help_modal') {
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_help_request',
            title: 'New NeedSignal Help Request',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: 'Request Title', style: 1, min_length: 4, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'description', label: 'Description', style: 2, min_length: 8, max_length: 1200, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'skills', label: 'Skills Needed (comma-separated)', style: 1, required: false }] },
              { type: 1, components: [{ type: 4, custom_id: 'priority', label: 'Priority (low/medium/high/urgent)', style: 1, required: false, value: 'medium' }] }
            ]
          }
        });
      }

      if (customId === 'menu_open_contrib_modal') {
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_contribution_custom',
            title: 'Log Community Contribution',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: 'Contribution Title', style: 1, min_length: 4, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', label: 'Public HTTPS Evidence URL', style: 1, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'notes', label: 'Summary', style: 2, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('open_evidence_modal:')) {
        const taskId = customId.slice('open_evidence_modal:'.length);
        const task = db.tasks.find((t) => t.id === taskId && t.communityId === community.id);
        if (!task) return finalizeAndRespond({ type: 4, data: { content: '❌ Task not found.', flags: 64 } });
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_evidence:${task.id}`,
            title: shortLabel(`Evidence: ${task.title}`, 42),
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', label: 'Public HTTPS Deliverable URL', style: 1, required: true, placeholder: 'https://github.com/...' }] },
              { type: 1, components: [{ type: 4, custom_id: 'notes', label: 'Deliverable Summary', style: 2, required: false }] }
            ]
          }
        });
      }

      if (customId === 'select_request_help' && selectedValue) {
        const targetReq = db.requests.find((r) => r.id === selectedValue && r.communityId === community.id);
        if (!targetReq) return finalizeAndRespond({ type: 4, data: { content: '❌ Request not found.', flags: 64 } });
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_offer:${targetReq.id}`,
            title: shortLabel(`Offer Help: ${targetReq.title}`, 42),
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'proposal', label: 'How can you help?', style: 2, min_length: 6, max_length: 1000, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'skills', label: 'Relevant Skills (comma-separated)', style: 1, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('offer_req:') || customId.startsWith('open_offer_modal:') || customId.startsWith('btn_offer_help:')) {
        const reqId = customId.split(':')[1];
        const res = await submitBotOfferForRequest({
          community,
          actor: linkedUser,
          requestId: reqId,
          proposal: `${linkedUser.name} offered to assist via Discord.`,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } }, {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'callback',
            actionName: 'offer_req',
            status: 'rejected',
            errorMessage: res.error
          });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: `✅ **Offer Submitted** by **${linkedUser.name}** on **${res.request.title}**.`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '✅ Accept Offer (Owner)', custom_id: `offer_acc:${res.offer.id}` },
                    { type: 2, style: 4, label: '❌ Decline', custom_id: `offer_dec:${res.offer.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'offer_req' }
        );
      }

      if (customId.startsWith('offer_acc:') || customId.startsWith('offer_dec:')) {
        const offerId = customId.split(':')[1];
        const decision = customId.startsWith('offer_acc:') ? 'accept' : 'decline';
        const res = await decideBotOffer({ community, actor: linkedUser, offerId, decision, explicitEnv: env });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          { type: 4, data: { content: `✅ **${res.message}**` } },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: customId.split(':')[0] }
        );
      }

      if (customId.startsWith('task_volunteer:') || customId.startsWith('claim_task:') || customId.startsWith('btn_task_claim:')) {
        const tid = customId.split(':')[1];
        const isClaim = customId.startsWith('claim_task:') || customId.startsWith('btn_task_claim:');
        const res = isClaim
          ? await claimBotTask({ community, actor: linkedUser, taskId: tid, explicitEnv: env })
          : await volunteerBotTask({ community, actor: linkedUser, taskId: tid, explicitEnv: env });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: `🙋 **${linkedUser.name}** is now active on task **${res.task.title}** (\`${res.task.status}\`).`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '📤 Submit Evidence', custom_id: `open_evidence_modal:${res.task.id}` },
                    { type: 2, style: 2, label: '📊 View Status', custom_id: `task_status:${res.task.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: isClaim ? 'claim_task' : 'task_volunteer' }
        );
      }

      if (customId.startsWith('btn_rev_approve:') || customId.startsWith('review_contrib:')) {
        const actionType = customId.startsWith('btn_rev_approve:') ? 'verify' : customId.split(':')[1];
        const contribId = customId.startsWith('btn_rev_approve:') ? customId.split(':')[1] : customId.split(':')[2];
        if (actionType === 'verify') {
          const res = await reviewBotContribution({
            community,
            actor: linkedUser,
            contributionId: contribId,
            decision: 'verified',
            reason: `Verified by ${linkedUser.name} via Discord`,
            explicitEnv: env
          });
          if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
          return finalizeAndRespond(
            {
              type: 4,
              data: { content: `✅ Contribution **${res.contribution.title}** verified by **${linkedUser.name}**!` }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'review_verify' }
          );
        }

        if (!access.isReviewer) {
          return finalizeAndRespond({ type: 4, data: { content: '⛔ Reviewer or owner permission required.', flags: 64 } });
        }

        const decision = actionType === 'reject' ? 'rejected' : 'revision_requested';
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_review:${decision}:${contribId}`,
            title: decision === 'rejected' ? 'Reject Contribution' : 'Request Revision / Info',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'reason',
                    label: decision === 'rejected' ? 'Rejection Reason' : 'What updates are needed?',
                    style: 2,
                    min_length: 4,
                    max_length: 600,
                    required: true
                  }
                ]
              }
            ]
          }
        });
      }

      if (customId.startsWith('rsvp_event:')) {
        const eventId = customId.slice('rsvp_event:'.length);
        const res = await toggleBotEventRsvp({ community, actor: linkedUser, eventId, explicitEnv: env });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: res.attending
                ? `✅ RSVP confirmed for **${res.event.title}** (${res.event.rsvps.length} going).`
                : `ℹ️ RSVP removed for **${res.event.title}**.`,
              flags: 64
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'rsvp_event' }
        );
      }

      if (customId.startsWith('vote_poll:')) {
        const [, pollId, altId] = customId.split(':');
        const pollTarget = db.polls.find((p) => p.id === pollId && p.communityId === community.id);
        if (!pollTarget) {
          return finalizeAndRespond({ type: 4, data: { content: '❌ Poll not found in this community.', flags: 64 } });
        }
        const updatedPoll = dbOperations.castVote(pollId, altId, linkedUser.id);
        if (!updatedPoll) {
          return finalizeAndRespond({ type: 4, data: { content: '⚠️ This poll is closed.', flags: 64 } });
        }
        const chosenAlt = updatedPoll.alternatives.find((a) => a.id === altId);
        const tallyText = updatedPoll.alternatives
          .map((a) => `• **${a.text}**: ${a.votes.length} vote(s)${a.id === altId ? ' ✅' : ''}`)
          .join('\n');
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              embeds: [
                {
                  title: `🗳️ Vote Recorded — ${updatedPoll.question}`,
                  description: `You voted for **${chosenAlt?.text || altId}**.\n\n${tallyText}`,
                  color: 0x8b5cf6
                }
              ],
              flags: 64
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'vote_poll' }
        );
      }

      return finalizeAndRespond({ type: 4, data: { content: `❌ Unrecognized action: \`${customId}\``, flags: 64 } });
    }

    // 4. MODAL_SUBMIT (type === 5)
    if (interaction.type === InteractionType.MODAL_SUBMIT) {
      const modalId = String(interaction.data?.custom_id || '');
      if (!linkedUser || !community) {
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl), {
          communityId: community?.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'modal',
          actionName: modalId,
          status: 'rejected'
        });
      }

      const isParticipationModal =
        modalId === 'modal_help_request' ||
        modalId.startsWith('modal_evidence:') ||
        modalId === 'modal_contribution_custom' ||
        modalId.startsWith('modal_offer:');

      if (isParticipationModal) {
        const mamModalCheck = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          userId: linkedUser.id,
          platform: 'discord',
          externalUserId: discordUserId,
          explicitEnv: env
        });
        if (!mamModalCheck.allowed) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⚠️ ${mamModalCheck.memberMessage || MEMBER_CAPACITY_MESSAGE}`, flags: 64 } },
            {
              communityId: community.id,
              userId: linkedUser.id,
              discordUserId,
              type: 'modal',
              actionName: modalId,
              status: 'rejected',
              errorMessage: 'Workspace MAM capacity reached'
            }
          );
        }
      }

      if (modalId === 'modal_help_request') {
        const title = extractModalField(interaction, 'title');
        const description = extractModalField(interaction, 'description');
        const skillsRaw = extractModalField(interaction, 'skills');
        const priRaw = extractModalField(interaction, 'priority').toLowerCase();
        const priority = (['low', 'medium', 'high', 'urgent'].includes(priRaw) ? priRaw : 'medium') as NeedSignalRequest['priority'];
        const skills = skillsRaw ? skillsRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
        const res = await submitBotHelpRequest({
          community,
          actor: linkedUser,
          title,
          description,
          skills,
          priority,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_help_request', status: 'rejected', errorMessage: res.error }
          );
        }
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              embeds: [
                {
                  title: `✅ Help Request Published: ${res.request.title}`,
                  description: `${res.request.description}\nPriority: \`${res.request.priority.toUpperCase()}\``,
                  color: 0x10b981
                }
              ],
              components: [{ type: 1, components: [{ type: 2, style: 1, label: '🤝 Offer Help', custom_id: `offer_req:${res.request.id}` }] }]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_help_request' }
        );
      }

      if (modalId.startsWith('modal_evidence:')) {
        const taskId = modalId.slice('modal_evidence:'.length);
        const evidenceUrl = extractModalField(interaction, 'evidence_url');
        const notes = extractModalField(interaction, 'notes');
        const res = await submitBotTaskEvidence({
          community,
          actor: linkedUser,
          taskId,
          evidenceUrl,
          summary: notes,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_evidence', status: 'rejected', errorMessage: res.error }
          );
        }
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              embeds: [
                {
                  title: `✅ Evidence Submitted for ${res.task.title}`,
                  description: `Proof URL: ${evidenceUrl}\nStatus: \`${res.contribution.reviewStatus}\``,
                  color: 0x10b981
                }
              ],
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '✅ Approve', custom_id: `review_contrib:verify:${res.contribution.id}` },
                    { type: 2, style: 1, label: '📝 Request Info', custom_id: `review_contrib:info:${res.contribution.id}` },
                    { type: 2, style: 4, label: '❌ Reject', custom_id: `review_contrib:reject:${res.contribution.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_evidence' }
        );
      }

      if (modalId === 'modal_contribution_custom') {
        const title = extractModalField(interaction, 'title');
        const evidenceUrl = extractModalField(interaction, 'evidence_url');
        const notes = extractModalField(interaction, 'notes');
        const res = await submitBotContribution({
          community,
          actor: linkedUser,
          title,
          description: notes || title,
          evidenceUrl,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_contribution_custom', status: 'rejected', errorMessage: res.error }
          );
        }
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: `✅ Contribution **${res.contribution.title}** logged for review (${evidenceUrl}).`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '✅ Approve', custom_id: `review_contrib:verify:${res.contribution.id}` },
                    { type: 2, style: 1, label: '📝 Request Info', custom_id: `review_contrib:info:${res.contribution.id}` },
                    { type: 2, style: 4, label: '❌ Reject', custom_id: `review_contrib:reject:${res.contribution.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_contribution_custom' }
        );
      }

      if (modalId.startsWith('modal_offer:')) {
        const reqId = modalId.slice('modal_offer:'.length);
        const proposal = extractModalField(interaction, 'proposal');
        const skillsRaw = extractModalField(interaction, 'skills');
        const skills = skillsRaw ? skillsRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
        const res = await submitBotOfferForRequest({
          community,
          actor: linkedUser,
          requestId: reqId,
          proposal,
          skills,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_offer', status: 'rejected', errorMessage: res.error }
          );
        }
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: `✅ Offer sent on **${res.request.title}** by **${linkedUser.name}**: "${proposal}"`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '✅ Accept Offer', custom_id: `offer_acc:${res.offer.id}` },
                    { type: 2, style: 4, label: '❌ Decline', custom_id: `offer_dec:${res.offer.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_offer' }
        );
      }

      if (modalId.startsWith('modal_review:')) {
        const [, decisionRaw, contribId] = modalId.split(':');
        const decision = decisionRaw === 'rejected' ? 'rejected' : 'revision_requested';
        const reason = extractModalField(interaction, 'reason');
        const res = await reviewBotContribution({
          community,
          actor: linkedUser,
          contributionId: contribId,
          decision,
          reason,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_review', status: 'rejected', errorMessage: res.error }
          );
        }
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: `✅ Contribution **${res.contribution.title}** updated to \`${res.contribution.reviewStatus}\` — Note: "${reason}"`
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_review' }
        );
      }

      return finalizeAndRespond({ type: 4, data: { content: '❌ Unsupported modal submission.', flags: 64 } });
    }

    return NextResponse.json({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: 'Unsupported interaction type.', flags: 64 }
    });
  } catch (err: unknown) {
    if (dedupeKey) {
      await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env).catch(() => {});
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Discord Interactions Error]:', message);
    return NextResponse.json(
      {
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: `❌ Error processing interaction: ${message}`, flags: 64 }
      },
      { status: 200 }
    );
  }
}

export async function GET(_req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  return NextResponse.json({
    status: 'online',
    endpoint: 'Discord Official HTTP Interactions Endpoint (Ed25519 Verified)',
    appId: env.DISCORD_APPLICATION_ID || '1565501338597462099',
    publicKeyConfigured: Boolean(env.DISCORD_PUBLIC_KEY || process.env.DISCORD_PUBLIC_KEY)
  });
}
