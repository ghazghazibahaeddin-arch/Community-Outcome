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
  bookBotExpertAppointment,
  buildDiscordHubMessage,
  claimBotTask,
  confirmBotTrustAttestation,
  createBotEvent,
  createBotPortfolioItem,
  createBotTrustAttestation,
  decideBotOffer,
  fileBotDispute,
  findCommunityForExternalChat,
  getUserCommunitiesForBot,
  isBotServiceEnabled,
  listBotCommunityExperts,
  listBotPortfolioItems,
  moderateBotMember,
  publishBotKnowledgeArticle,
  resolveBotDispute,
  resolveCommunityAccessForBot,
  resolveLinkedBotUser,
  reviewBotContribution,
  searchBotKnowledge,
  submitBotContribution,
  submitBotHelpRequest,
  submitBotOfferForRequest,
  submitBotTaskEvidence,
  syncDiscordMemberRoles,
  toggleBotEventRsvp,
  toggleBotPortfolioVisibility,
  upsertBotExpertProfile,
  volunteerBotTask
} from '@/lib/services/botDomainService';
import { Community, KudosCategory, KudosLinkedEntityType, NeedSignalRequest, User } from '@/lib/types';
import {
  isExternalConnectionPausedForCommunity,
  MEMBER_CAPACITY_MESSAGE,
  trackMonthlyActiveMemberForCommunity,
  verifyCommunityEntitlement
} from '@/lib/services/subscriptionService';
import {
  buildCommunityExperienceState,
  completeDailyQuest,
  giveMemberKudos,
  joinCommunityChallenge,
  performDailyCheckIn,
  requestOrRefreshMeetMatch,
  respondMeetMatch,
  submitQotdAnswer
} from '@/lib/services/experienceService';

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

function buildUnlinkedProfileResponse(appUrl: string, featureLabel?: string, isAr = false) {
  const oauthConnectUrl = `${appUrl}/api/discord/connect?mode=user&redirect=true`;
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr
            ? `🔒 اربط حسابك في Community OS${featureLabel ? ` (${featureLabel})` : ''}`
            : `🔒 Link Your Community OS Profile${featureLabel ? ` (${featureLabel})` : ''}`,
          description: isAr
            ? `معرّف ديسكورد الخاص بك غير مربوط بحساب موثق بعد.\n\n` +
              `**الخيار 1:** اضغط **تسجيل الدخول وربط Discord** أدناه.\n` +
              `**الخيار 2:** أنشئ كود \`OS-XXXX\` من مساحة العضو ثم نفّذ \`/connect code:OS-XXXX\`.`
            : `Your Discord ID is not linked to a verified Community OS account yet.\n\n` +
              `**Option 1:** Tap **Sign In & Link Discord** below.\n` +
              `**Option 2:** Generate an \`OS-XXXX\` code in Member Space and run \`/connect code:OS-XXXX\`.`,
          color: 0xf59e0b
        }
      ],
      components: [
        {
          type: 1,
          components: [buildSafeUrlButton(isAr ? '⚡ تسجيل الدخول وربط Discord' : '⚡ Sign In & Link Discord', oauthConnectUrl)]
        }
      ],
      flags: 64
    }
  };
}

function buildHubPayload(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  isAr = false,
  multiCommCount = 0
) {
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: buildDiscordHubMessage(community, linkedUser, appUrl, isAr, multiCommCount)
  };
}

function buildDiscoverPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser?.id || 'guest');
  if (!state || !state.settings.enabled) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: isAr
          ? `ℹ️ طبقة اكتشف والعب معطلة حالياً في إعدادات **${community.name}**.`
          : `ℹ️ Discover & Play is currently paused in **${community.name}** settings.`,
        flags: 64
      }
    };
  }

  const questTitle = isAr ? state.todaysQuest.titleAr : state.todaysQuest.title;
  const qotdText = isAr ? state.qotd.prompt.promptAr || state.qotd.prompt.prompt : state.qotd.prompt.prompt;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `✨ ${community.name} — اكتشف والعب` : `✨ ${community.name} — Discover & Play`,
          description: isAr
            ? `💬 **سؤال اليوم:** *${qotdText}*`
            : `💬 **Question of the Day:** *${qotdText}*`,
          color: 0x6366f1,
          fields: [
            {
              name: isAr ? '☀️ الحضور اليومي' : '☀️ Daily Check-in',
              value: state.myCheckInToday
                ? isAr
                  ? `✅ مكتمل (السلسلة: ${state.myStreakCount})`
                  : `✅ Checked in (Streak: ${state.myStreakCount})`
                : isAr
                ? `لم يُسجل (السلسلة: ${state.myStreakCount})`
                : `Not yet (Streak: ${state.myStreakCount})`,
              inline: true
            },
            {
              name: isAr ? '🎯 مهمة اليوم' : "🎯 Today's Quest",
              value: `${state.todaysQuest.completed ? '✅' : '⏳'} ${questTitle}`,
              inline: true
            },
            {
              name: isAr ? '🏅 الشارات والأثر' : '🏅 Badges & Impact',
              value: `${state.myEarnedBadges.length} ${isAr ? 'شارة' : 'badges'} · ${state.impactCounter.verifiedContributions} ${isAr ? 'مساهمة موثقة' : 'verified'}`,
              inline: true
            }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: isAr ? '☀️ تسجيل حضور' : '☀️ Check In', custom_id: 'dexp_checkin' },
            { type: 2, style: 1, label: isAr ? '🎯 إكمال المهمة' : '🎯 Verify Quest', custom_id: 'dexp_quest' },
            { type: 2, style: 1, label: isAr ? '💬 إجابة سؤال اليوم' : '💬 Answer QOTD', custom_id: 'dexp_qotd' },
            { type: 2, style: 2, label: isAr ? '🙏 إرسال شكر' : '🙏 Give Kudos', custom_id: 'dexp_kudos' }
          ]
        },
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: isAr ? '🏆 المتصدرون' : '🏆 Leaderboard', custom_id: 'dexp_lb' },
            { type: 2, style: 2, label: isAr ? '🔥 التحديات' : '🔥 Challenges', custom_id: 'dexp_chl' },
            { type: 2, style: 2, label: isAr ? '🤝 تعارف أسبوعي' : '🤝 Meet Someone', custom_id: 'dexp_meet' },
            buildSafeUrlButton(isAr ? '🌐 فتح Discover & Play' : '🌐 Open Web Discover', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildDiscoverLeaderboardPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser?.id || 'guest');
  const rows = state?.leaderboard.weekly || [];
  const desc =
    rows.length > 0
      ? rows
          .slice(0, 10)
          .map(
            (e, i) =>
              `**${i + 1}. ${e.userName}** — **${e.score}** pts (${e.verifiedContributions}✓ ${e.completedTasks}📋 ${e.kudosReceived}🙏)`
          )
          .join('\n')
      : isAr
      ? 'لا يوجد أعضاء مشتركون (Opt-in) بنتائج موثقة هذا الأسبوع بعد.'
      : 'No opted-in members with verified outcomes this week yet.';

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🏆 ${community.name} — لوحة الشرف الأسبوعية (Opt-in)` : `🏆 ${community.name} — Weekly Verified Leaderboard`,
          description: desc,
          color: 0xf59e0b,
          footer: {
            text: isAr
              ? 'يعتمد فقط على المساهمات والمهام والشكر المرتبط بعمل حقيقي'
              : 'Opt-in only · Weighted strictly by verified work & peer kudos'
          }
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: isAr ? '✨ اكتشف والعب' : '✨ Discover & Play', custom_id: 'menu_discover' },
            buildSafeUrlButton(isAr ? '🌐 التفاصيل على الويب' : '🌐 View Full Board', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildDiscoverChallengesPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser?.id || 'guest');
  const challenges = state?.challenges || [];
  const fields = challenges.slice(0, 6).map((entry) => {
    const ch = entry.challenge;
    return {
      name: `${isAr && ch.titleAr ? ch.titleAr : ch.title} [${ch.mode}/${ch.schedule}]`,
      value: `${isAr ? 'التقدم' : 'Progress'}: \`${entry.currentProgress}/${ch.targetCount}\` (${entry.progressPct}%) ${entry.joined ? (isAr ? '✅ مشترك' : '✅ Joined') : ''}`,
      inline: false
    };
  });
  const joinable = challenges.filter((c) => !c.joined).slice(0, 20);
  const components: any[] = [];
  if (joinable.length > 0 && linkedUser) {
    components.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'select_dexp_join',
          placeholder: isAr ? 'اختر تحدياً للانضمام...' : 'Join an active challenge...',
          options: joinable.map((entry) => ({
            label: shortLabel(isAr && entry.challenge.titleAr ? entry.challenge.titleAr : entry.challenge.title, 80),
            value: entry.challenge.id,
            description: `${entry.currentProgress}/${entry.challenge.targetCount} (${entry.challenge.mode})`
          }))
        }
      ]
    });
  }
  components.push({
    type: 1,
    components: [
      { type: 2, style: 2, label: isAr ? '✨ اكتشف والعب' : '✨ Discover & Play', custom_id: 'menu_discover' },
      buildSafeUrlButton(isAr ? '🌐 التحديات على الويب' : '🌐 Open Web Hub', hubLink)
    ]
  });
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🔥 ${community.name} — تحديات المجتمع` : `🔥 ${community.name} — Community Challenges`,
          description:
            challenges.length === 0
              ? isAr
                ? 'لا توجد تحديات نشطة حالياً.'
                : 'No active challenges right now.'
              : undefined,
          color: 0xf97316,
          fields
        }
      ],
      components,
      flags: 64
    }
  };
}

function buildDiscoverKudosPayload(community: Community, linkedUser: User, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser.id);
  const candidates = (state?.kudosLinkableEntities || []).slice(0, 15);
  const components: any[] = [];
  if (candidates.length > 0) {
    components.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'select_dexp_kudos_entity',
          placeholder: isAr ? 'اختر العمل لإرسال الشكر...' : 'Pick a contribution/task to thank someone...',
          options: candidates.map((item) => ({
            label: shortLabel(`${item.recipientName}: ${item.title}`, 80),
            value: `${item.type}:${item.id}:${item.recipientUserId}`,
            description: shortLabel(item.type, 60)
          }))
        }
      ]
    });
  }
  components.push({
    type: 1,
    components: [
      { type: 2, style: 2, label: isAr ? '✨ اكتشف والعب' : '✨ Discover & Play', custom_id: 'menu_discover' },
      buildSafeUrlButton(isAr ? '🌐 لوحة الشكر' : '🌐 Thank You Wall', hubLink)
    ]
  });
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🙏 ${community.name} — إرسال شكر (Kudos)` : `🙏 ${community.name} — Give Peer Kudos`,
          description:
            candidates.length > 0
              ? isAr
                ? 'اختر مساهمة أو مهمة حقيقية أدناه لفتح نافذة الشكر المرتبطة بالعمل:'
                : 'Select a verified work item below to send peer Kudos linked directly to that collaboration:'
              : isAr
              ? 'لا توجد عناصر عمل مرتبطة بأعضاء آخرين بعد.'
              : 'No work items involving another community member yet.',
          color: 0xec4899
        }
      ],
      components,
      flags: 64
    }
  };
}

function buildDiscoverMeetPayload(community: Community, linkedUser: User, isAr = false) {
  const state = buildCommunityExperienceState(community.id, linkedUser.id);
  const match = state?.meetSomeone.currentMatch;
  const rows: any[] = [];
  let description = '';
  if (!match) {
    description = isAr
      ? 'المطابقة الأسبوعية تقترح عضواً متوافقاً معك للتعاون (اختيارية وبموافقة الطرفين).'
      : 'Weekly opt-in matching pairs compatible collaborators. Handles stay hidden until both accept.';
    rows.push({
      type: 1,
      components: [{ type: 2, style: 1, label: isAr ? '🔍 البحث عن مطابقة' : '🔍 Find Weekly Match', custom_id: 'dexp_meet_find' }]
    });
  } else {
    description = isAr
      ? `• **الشريك المقترح:** ${match.partnerName}\n• **السبب:** ${match.reason}\n• **الحالة:** \`${match.status}\``
      : `• **Suggested Partner:** ${match.partnerName}\n• **Why matched:** ${match.reason}\n• **Status:** \`${match.status}\``;
    if (match.status === 'matched') {
      description += isAr
        ? `\n\n🎉 **تم القبول من الطرفين!**\n${match.partnerDiscord ? `• Discord: @${match.partnerDiscord}\n` : ''}${match.partnerTelegram ? `• Telegram: @${match.partnerTelegram}` : ''}`
        : `\n\n🎉 **Mutual Match Confirmed!**\n${match.partnerDiscord ? `• Discord: @${match.partnerDiscord}\n` : ''}${match.partnerTelegram ? `• Telegram: @${match.partnerTelegram}` : ''}`;
    } else if (!match.iAccepted && match.status !== 'declined') {
      rows.push({
        type: 1,
        components: [
          { type: 2, style: 3, label: isAr ? '✅ موافقة' : '✅ Accept', custom_id: `dexp_meet_acc:${match.id}` },
          { type: 2, style: 4, label: isAr ? '✖️ اعتذار' : '✖️ Decline', custom_id: `dexp_meet_dec:${match.id}` }
        ]
      });
    }
  }
  rows.push({
    type: 1,
    components: [{ type: 2, style: 2, label: isAr ? '✨ اكتشف والعب' : '✨ Back to Discover', custom_id: 'menu_discover' }]
  });
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? '🤝 تعارف أسبوعي (Meet Someone)' : '🤝 Weekly Mutual Matching (Meet Someone)',
          description,
          color: 0x10b981
        }
      ],
      components: rows,
      flags: 64
    }
  };
}

function buildRequestsPayload(community: Community, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const openRequests = db.requests
    .filter((r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status))
    .slice(0, 6);

  const fields = openRequests.map((r) => ({
    name: `🆘 ${r.title} (${r.priority.toUpperCase()})`,
    value: isAr
      ? `الحالة: \`${r.status}\` • العروض: ${db.offers.filter((o) => o.requestId === r.id).length}`
      : `Status: \`${r.status}\` • Offers: ${db.offers.filter((o) => o.requestId === r.id).length}`,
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
          placeholder: isAr ? 'اختر طلباً لتقديم عرض مساعدة...' : 'Select a request to offer help...',
          options: openRequests.map((r) => ({
            label: shortLabel(r.title, 80),
            value: r.id,
            description: isAr
              ? `الأولوية: ${r.priority.toUpperCase()} • ${r.status}`
              : `Priority: ${r.priority.toUpperCase()} • ${r.status}`
          }))
        }
      ]
    });
  }
  components.push({
    type: 1,
    components: [
      { type: 2, style: 1, label: isAr ? '➕ طلب مساعدة جديد' : '➕ New Help Request', custom_id: 'menu_open_help_modal' },
      { type: 2, style: 2, label: isAr ? '📜 حالتي' : '📜 My Status', custom_id: 'menu_mycontributions' },
      buildSafeUrlButton(isAr ? '🌐 الطلبات على الويب' : '🌐 Web Requests', hubLink)
    ]
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🆘 ${community.name} — طلبات NeedSignal` : `🆘 ${community.name} — NeedSignal Requests`,
          description:
            openRequests.length > 0
              ? isAr
                ? 'اختر أي طلب أدناه لتقديم عرض مساعدة، أو أنشئ طلباً جديداً:'
                : 'Select any request below to submit a helper proposal, or create a new request:'
              : isAr
              ? 'لا توجد طلبات مساعدة مفتوحة حالياً. اضغط **طلب مساعدة جديد** لإنشاء واحد.'
              : 'No active open help requests right now. Click **New Help Request** to create one.',
          color: 0x3b82f6,
          fields
        }
      ],
      components,
      flags: 64
    }
  };
}

function buildOfferHelpPickerPayload(community: Community, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const openRequests = db.requests
    .filter((r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status))
    .slice(0, 6);

  if (openRequests.length === 0) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: isAr
          ? 'ℹ️ لا توجد طلبات مفتوحة بحاجة لمساعدة في هذا المجتمع حالياً.'
          : 'ℹ️ No open help requests need assistance in this community right now.',
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 1, label: isAr ? '➕ إنشاء طلب مساعدة' : '➕ Create Help Request', custom_id: 'menu_open_help_modal' },
              buildSafeUrlButton(isAr ? '🌐 فتح مركز الويب' : '🌐 Open Web Hub', hubLink)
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
          title: isAr ? `🤝 تقديم مساعدة في ${community.name}` : `🤝 Offer Help in ${community.name}`,
          description: isAr
            ? 'اختر طلباً نشطاً من القائمة أدناه لإرسال عرض المساعدة عبر النافذة:'
            : 'Choose an active request from the selector below to send your helper proposal via modal:',
          color: 0x10b981,
          fields: openRequests.map((r) => ({
            name: shortLabel(r.title, 80),
            value: isAr
              ? `الأولوية: \`${r.priority.toUpperCase()}\` • العروض الحالية: ${db.offers.filter((o) => o.requestId === r.id).length}`
              : `Priority: \`${r.priority.toUpperCase()}\` • Current offers: ${db.offers.filter((o) => o.requestId === r.id).length}`,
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
              placeholder: isAr ? 'اختر طلباً لإرسال عرضك...' : 'Pick a request to submit your offer...',
              options: openRequests.map((r) => ({
                label: shortLabel(r.title, 80),
                value: r.id,
                description: isAr
                  ? `الأولوية: ${r.priority.toUpperCase()} • ${r.status}`
                  : `Priority: ${r.priority.toUpperCase()} • ${r.status}`
              }))
            }
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildMyTasksPayload(community: Community, linkedUser: User, isAr = false) {
  const db = getDatabase();
  const myTasks = db.tasks.filter(
    (t) => t.assigneeId === linkedUser.id && t.communityId === community.id && t.status !== 'completed'
  );
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🎯 مهامي النشطة — ${community.name}` : `🎯 My Active Tasks — ${community.name}`,
          description:
            myTasks.length > 0
              ? myTasks.slice(0, 6).map((t, i) => `${i + 1}. **${t.title}** (\`${t.status}\`)`).join('\n')
              : isAr
              ? 'ليس لديك مهام مسندة نشطة في هذا المجتمع حالياً. تصفح `/tasks` للتطوع أو استلام مهمة.'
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
                  label: shortLabel(isAr ? `إثبات: ${t.title}` : `Evidence: ${t.title}`, 34),
                  custom_id: `open_evidence_modal:${t.id}`
                }))
              }
            ]
          : []),
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: isAr ? '📜 مساهماتي وعروضي' : '📜 My Contributions & Offers', custom_id: 'menu_mycontributions' },
            { type: 2, style: 1, label: isAr ? '📋 تصفح المهام' : '📋 Browse Open Tasks', custom_id: 'menu_tasks' }
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildPassportPayload(community: Community, linkedUser: User, appUrl: string, isAr = false) {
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
          title: isAr ? `🎖️ جواز العضو — ${linkedUser.name}` : `🎖️ Member Passport — ${linkedUser.name}`,
          description: linkedUser.passport?.biography || linkedUser.bio || (isAr ? 'عضو موثق في Community OS' : 'Verified Community OS Member'),
          color: 0x6366f1,
          fields: [
            { name: isAr ? 'إجمالي المخرجات الموثقة' : 'Total Verified Outcomes', value: String(verifiedCount), inline: true },
            { name: isAr ? `في ${community.name}` : `In ${community.name}`, value: String(communityVerified), inline: true },
            { name: isAr ? 'المهارات' : 'Skills', value: skillsList || (isAr ? 'لا توجد مهارات مسجلة' : 'None listed'), inline: false }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: isAr ? '📜 تتبع نشاطي' : '📜 Track My Activity', custom_id: 'menu_mycontributions' },
            buildSafeUrlButton(isAr ? '🌐 فتح الجواز الكامل' : '🌐 Open Full Passport', `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildMyContributionsPayload(community: Community, linkedUser: User, isAr = false) {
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
      : isAr ? '_لا توجد طلبات مقدمة بعد._' : '_No requests submitted yet._';
  const offerLines =
    myOffers.length > 0
      ? myOffers
          .map((o) => {
            const reqTitle = db.requests.find((r) => r.id === o.requestId)?.title || o.requestId;
            return isAr
              ? `• عرض لـ **${shortLabel(reqTitle, 38)}** — \`${o.status}\``
              : `• Offer for **${shortLabel(reqTitle, 38)}** — \`${o.status}\``;
          })
          .join('\n')
      : isAr ? '_لا توجد عروض مساعدة بعد._' : '_No helper offers submitted yet._';
  const contribLines =
    myContribs.length > 0
      ? myContribs
          .map(
            (c) =>
              `• **${c.title}** — \`${c.reviewStatus}\`${c.decisionReason ? ` ("${shortLabel(c.decisionReason, 60)}")` : ''}`
          )
          .join('\n')
      : isAr ? '_لا توجد مساهمات مسجلة بعد._' : '_No contributions logged yet._';

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `📜 نشاطي وحالتي — ${community.name}` : `📜 My Activity & Status — ${community.name}`,
          description: isAr
            ? `متابعة خاصة ومباشرة لحساب **${linkedUser.name}**`
            : `Live private status tracker for **${linkedUser.name}**`,
          color: 0x3b82f6,
          fields: [
            { name: isAr ? '🆘 طلباتي' : '🆘 My Requests', value: reqLines, inline: false },
            { name: isAr ? '🤝 عروضي' : '🤝 My Offers', value: offerLines, inline: false },
            { name: isAr ? '📦 مساهماتي' : '📦 My Contributions', value: contribLines, inline: false }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: isAr ? '📤 تسجيل مساهمة' : '📤 Log Contribution', custom_id: 'menu_open_contrib_modal' },
            { type: 2, style: 1, label: isAr ? '🎯 مهامي' : '🎯 My Tasks', custom_id: 'menu_mytasks' }
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildNotificationsPayload(community: Community, linkedUser: User, isAr = false) {
  const db = getDatabase();
  const list = db.notifications.filter((n) => n.userId === linkedUser.id).slice(0, 7);
  const unreadCount = db.notifications.filter((n) => n.userId === linkedUser.id && !n.read).length;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr
            ? `🔔 إشعاراتك الخاصة (${unreadCount} غير مقروء)`
            : `🔔 Private Inbox — ${community.name} (${unreadCount} unread)`,
          description:
            list.length > 0
              ? list
                  .map((n, i) => `${i + 1}. ${n.read ? '▫️' : '🔵'} **${n.title}**\n   ${shortLabel(n.message, 100)}`)
                  .join('\n\n')
              : isAr
              ? 'لا توجد إشعارات جديدة في حسابك.'
              : 'You have no notifications yet.',
          color: 0x3b82f6
        }
      ],
      components:
        list.length > 0
          ? [
              {
                type: 1,
                components: [
                  {
                    type: 2,
                    style: 3,
                    label: isAr ? '✅ تعليم الكل كمقروء' : '✅ Mark All Read',
                    custom_id: 'notif_read_all'
                  },
                  {
                    type: 2,
                    style: 2,
                    label: isAr ? '🔄 مزامنة الأدوار' : '🔄 Sync Roles',
                    custom_id: 'btn_sync_roles'
                  }
                ]
              }
            ]
          : [],
      flags: 64
    }
  };
}

function buildPollsPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const activePolls = db.polls.filter((p) => p.communityId === community.id).slice(0, 2);
  const access = linkedUser ? resolveCommunityAccessForBot(db, linkedUser, community) : null;
  const isStaff = Boolean(access?.ok && access.isStaff);

  if (activePolls.length === 0) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        embeds: [
          {
            title: isAr ? `🗳️ ${community.name} — التصويتات والقرارات` : `🗳️ ${community.name} — Polls & Decisions`,
            description: isAr
              ? 'لا توجد استطلاعات قرار حالياً. يمكنك إنشاء تصويت عبر `/poll`.'
              : 'There are no polls right now. Create one with `/poll` or open the Web Hub.',
            color: 0x8b5cf6
          }
        ],
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 1, label: isAr ? '➕ تصويت جديد' : '➕ Create Poll', custom_id: 'menu_open_poll_modal' },
              { type: 2, style: 2, label: isAr ? '📅 الفعاليات' : '📅 Events', custom_id: 'menu_events' },
              buildSafeUrlButton(isAr ? '🌐 التصويتات على الويب' : '🌐 Open Web Polls', hubLink)
            ]
          }
        ],
        flags: 64
      }
    };
  }

  const fields = activePolls.map((p) => {
    const summary = (p.alternatives || [])
      .map((a) => {
        const votes = a.votes || [];
        const voted = linkedUser ? votes.includes(linkedUser.id) : false;
        const win = p.winningAlternativeId === a.id ? ' 🏆' : '';
        return `${voted ? '✅' : '▫️'} **${a.text}** (${votes.length} ${isAr ? 'صوت' : 'votes'})${win}`;
      })
      .join('\n');
    return { name: `📊 ${isAr && p.questionAr ? p.questionAr : p.question} [${p.status}]`, value: summary || '-', inline: false };
  });

  const voteRows: any[] = [];
  activePolls.forEach((p) => {
    if (p.status === 'open') {
      voteRows.push({
        type: 1,
        components: (p.alternatives || []).slice(0, 4).map((a) => {
          const votes = a.votes || [];
          const voted = linkedUser ? votes.includes(linkedUser.id) : false;
          return {
            type: 2,
            style: voted ? 3 : 1,
            label: shortLabel(`${voted ? '✓ ' : ''}${a.text} (${votes.length})`, 40),
            custom_id: `vote_poll:${p.id}:${a.id}`
          };
        })
      });
    }
    if (isStaff || (linkedUser && p.creatorId === linkedUser.id)) {
      const staffBtns: any[] = [];
      if (p.status === 'open') {
        staffBtns.push({
          type: 2,
          style: 4,
          label: isAr ? `🔒 إغلاق: ${shortLabel(p.question, 16)}` : `🔒 Close: ${shortLabel(p.question, 16)}`,
          custom_id: `poll_close:${p.id}`
        });
      }
      if (!p.executionPlanId && isStaff) {
        staffBtns.push({
          type: 2,
          style: 3,
          label: isAr ? '📋 تحويل لخطة' : '📋 Poll2Plan',
          custom_id: `poll_plan:${p.id}`
        });
      }
      if (staffBtns.length > 0 && voteRows.length < 4) {
        voteRows.push({ type: 1, components: staffBtns });
      }
    }
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🗳️ ${community.name} — تصويتات Poll2Plan` : `🗳️ ${community.name} — Poll2Plan Decisions`,
          description: isAr ? 'اضغط على أي خيار لتسجيل صوتك أو تغييره:' : 'Tap an option button below to cast or switch your vote:',
          color: 0x8b5cf6,
          fields
        }
      ],
      components: [
        ...voteRows.slice(0, 4),
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: isAr ? '➕ تصويت جديد' : '➕ New Poll', custom_id: 'menu_open_poll_modal' },
            { type: 2, style: 2, label: isAr ? '📅 الفعاليات' : '📅 Events', custom_id: 'menu_events' },
            buildSafeUrlButton(isAr ? '🌐 فتح الويب' : '🌐 Open Web Polls', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildTasksPayload(community: Community, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const tasks = db.tasks.filter((t) => t.communityId === community.id && t.status !== 'completed').slice(0, 6);

  const fields = tasks.map((t) => {
    const assignee = t.assigneeId
      ? db.users.find((u) => u.id === t.assigneeId)?.name || (isAr ? 'مسندة' : 'Assigned')
      : isAr ? 'متاحة' : 'Unclaimed';
    return {
      name: `📌 ${t.title}`,
      value: isAr ? `الحالة: \`${t.status}\` • المسؤول: ${assignee}` : `Status: \`${t.status}\` • Owner: ${assignee}`,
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
          placeholder: isAr ? 'اختر مهمة (تطوع، إثبات، عرض الحالة)...' : 'Inspect a task (Volunteer, Submit Evidence, View Status)...',
          options: tasks.map((t) => ({
            label: shortLabel(t.title, 80),
            value: t.id,
            description: isAr ? `الحالة: ${t.status}` : `Status: ${t.status}`
          }))
        }
      ]
    });
  }
  components.push({
    type: 1,
    components: [
      { type: 2, style: 3, label: isAr ? '📤 تسجيل مساهمة مستقلة' : '📤 Log Standalone Contribution', custom_id: 'menu_open_contrib_modal' },
      buildSafeUrlButton(isAr ? '🌐 المهام على الويب' : '🌐 Web Tasks', hubLink)
    ]
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `📋 ${community.name} — مهام QuestLoop` : `📋 ${community.name} — QuestLoop Tasks`,
          description:
            tasks.length > 0
              ? isAr
                ? 'اختر مهمة من القائمة لعرض التفاصيل، التطوع، إرسال الإثبات، أو فحص الحالة:'
                : 'Choose a task from the dropdown to view full details, volunteer, submit evidence, or inspect status:'
              : isAr
              ? 'لا توجد مهام نشطة في هذا المجتمع حالياً.'
              : 'No active tasks in this community right now.',
          color: 0x10b981,
          fields
        }
      ],
      components,
      flags: 64
    }
  };
}

function buildTaskDetailPayload(community: Community, taskId: string, appUrl: string, isAr = false) {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === taskId && t.communityId === community.id);
  if (!task) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: isAr ? '❌ المهمة غير موجودة في هذا المجتمع.' : '❌ Task not found in this community.', flags: 64 }
    };
  }
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const assignee = task.assigneeId
    ? db.users.find((u) => u.id === task.assigneeId)?.name || task.assigneeId
    : isAr ? 'غير مسندة' : 'Unassigned';
  const contribCount = db.contributions.filter((c) => c.relatedTaskId === task.id).length;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: `📌 ${task.title}`,
          description: task.description || (isAr ? 'لا يوجد وصف إضافي.' : 'No additional description.'),
          color: 0x10b981,
          fields: [
            { name: isAr ? 'الحالة' : 'Status', value: `\`${task.status}\``, inline: true },
            { name: isAr ? 'المسؤول' : 'Assignee', value: assignee, inline: true },
            { name: isAr ? 'الإثباتات' : 'Submissions', value: String(contribCount), inline: true },
            { name: isAr ? 'المخرج المتوقع' : 'Expected Output', value: task.expectedOutput || (isAr ? 'رابط إثبات موثق' : 'Verifiable deliverable link'), inline: false }
          ]
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: isAr ? '🙋 تطوع / استلام' : '🙋 Volunteer / Claim', custom_id: `task_volunteer:${task.id}` },
            { type: 2, style: 3, label: isAr ? '📤 إرسال إثبات' : '📤 Submit Evidence', custom_id: `open_evidence_modal:${task.id}` },
            { type: 2, style: 2, label: isAr ? '📊 عرض الحالة' : '📊 View Status', custom_id: `task_status:${task.id}` },
            buildSafeUrlButton(isAr ? '🌐 مركز الويب' : '🌐 Web Hub', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildEventsPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const events = db.events.filter((e) => e.communityId === community.id).slice(0, 4);

  const fields = events.map((e) => {
    const attending = linkedUser ? e.rsvps.some((r) => r.userId === linkedUser.id) : false;
    return {
      name: `📅 ${e.title}`,
      value: isAr
        ? `${e.date.slice(0, 16).replace('T', ' ')} • ${e.location}\nالمسجلون: **${e.rsvps.length}** ${attending ? '• ✅ مسجل' : ''}`
        : `${e.date.slice(0, 16).replace('T', ' ')} • ${e.location}\nRSVPs: **${e.rsvps.length}** ${attending ? '• ✅ Going' : ''}`,
      inline: false
    };
  });

  const buttons = events.map((e) => {
    const attending = linkedUser ? e.rsvps.some((r) => r.userId === linkedUser.id) : false;
    return {
      type: 2,
      style: attending ? 4 : 3,
      label: shortLabel(`${attending ? (isAr ? 'إلغاء التسجيل' : 'Cancel RSVP') : (isAr ? 'تسجيل حضور' : 'RSVP')}: ${e.title}`, 38),
      custom_id: `rsvp_event:${e.id}`
    };
  });

  const openPollsCount = db.polls.filter((p) => p.communityId === community.id && p.status === 'open').length;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `📅 ${community.name} — الفعاليات والتصويتات` : `📅 ${community.name} — Community Events & Polls`,
          description:
            (events.length > 0
              ? isAr ? 'اضغط أدناه لتأكيد الحضور أو إلغائه:' : 'Click below to RSVP or withdraw:'
              : isAr ? 'لا توجد فعاليات مجدولة حالياً.' : 'No scheduled events right now.') +
            (openPollsCount > 0
              ? isAr
                ? `\n\n🗳️ يوجد **${openPollsCount} تصويت(ات) مفتوحة** بانتظار صوتك.`
                : `\n\n🗳️ **${openPollsCount} open poll(s)** ready for your vote.`
              : ''),
          color: 0x8b5cf6,
          fields
        }
      ],
      components: [
        ...(buttons.length > 0 ? [{ type: 1, components: buttons }] : []),
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: isAr ? '➕ جدولة فعالية' : '➕ Schedule Event', custom_id: 'menu_open_event_modal' },
            { type: 2, style: 1, label: isAr ? `🗳️ التصويتات (${openPollsCount})` : `🗳️ Polls & Decisions (${openPollsCount})`, custom_id: 'menu_polls' },
            buildSafeUrlButton(isAr ? '🌐 الفعاليات على الويب' : '🌐 Open Web Events', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildCommunityInfoPayload(community: Community, appUrl: string, isAr = false) {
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
          description: community.description || (isAr ? 'مساحة عمل Community OS' : 'Community OS Workspace'),
          color: 0x3b82f6,
          fields: [
            { name: isAr ? 'التصنيف' : 'Category', value: community.category, inline: true },
            { name: isAr ? 'الأعضاء' : 'Members', value: String(membersCount), inline: true },
            { name: isAr ? 'المخرجات الموثقة' : 'Verified Outcomes', value: String(verifiedOutcomes), inline: true },
            ...(rules ? [{ name: isAr ? 'قوانين المجتمع' : 'Community Rules', value: rules, inline: false }] : [])
          ]
        }
      ],
      components: [{ type: 1, components: [buildSafeUrlButton(isAr ? '🌐 فتح مركز الويب' : '🌐 Open Web Hub', hubLink)] }],
      flags: 64
    }
  };
}

function buildOffersPayload(community: Community, linkedUser: User, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const access = resolveCommunityAccessForBot(db, linkedUser, community);
  const isStaff = Boolean(access.ok && access.isStaff);

  const commOffers = db.offers
    .filter((o) => {
      if (o.communityId !== community.id) return false;
      if (isStaff || o.memberId === linkedUser.id) return true;
      const req = db.requests.find((r) => r.id === o.requestId);
      return req?.creatorId === linkedUser.id;
    })
    .sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1))
    .slice(0, 5);

  const fields = commOffers.map((o) => {
    const req = db.requests.find((r) => r.id === o.requestId);
    const helper = db.users.find((u) => u.id === o.memberId);
    return {
      name: `🤝 ${shortLabel(req?.title || o.requestId, 65)} [${o.status.toUpperCase()}]`,
      value: isAr
        ? `المساعد: **${helper?.name || o.memberId}** • العرض: ${shortLabel(o.proposedHelp, 120)}`
        : `Helper: **${helper?.name || o.memberId}** • Proposal: ${shortLabel(o.proposedHelp, 120)}`,
      inline: false
    };
  });

  const actionRows: any[] = [];
  const actionablePending = commOffers
    .filter((o) => {
      if (o.status !== 'pending') return false;
      const req = db.requests.find((r) => r.id === o.requestId);
      return isStaff || req?.creatorId === linkedUser.id;
    })
    .slice(0, 2);

  for (const o of actionablePending) {
    const reqTitle = db.requests.find((r) => r.id === o.requestId)?.title || o.requestId;
    actionRows.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: shortLabel(isAr ? `✅ قبول: ${reqTitle}` : `✅ Accept: ${reqTitle}`, 38),
          custom_id: `offer_acc:${o.id}`
        },
        {
          type: 2,
          style: 4,
          label: shortLabel(isAr ? `❌ رفض` : `❌ Decline`, 30),
          custom_id: `offer_dec:${o.id}`
        }
      ]
    });
  }

  actionRows.push({
    type: 1,
    components: [
      { type: 2, style: 1, label: isAr ? '🆘 تصفح الطلبات' : '🆘 Browse Requests', custom_id: 'menu_requests' },
      buildSafeUrlButton(isAr ? '🌐 العروض على الويب' : '🌐 Open Web Offers', hubLink)
    ]
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🤝 ${community.name} — عروض المساعدة` : `🤝 ${community.name} — Helper Offers`,
          description:
            commOffers.length > 0
              ? isAr
                ? 'أحدث عروض المساعدة المقدمة لطلبات المجتمع (يمكن لصاحب الطلب أو المشرف قبولها/رفضها أدناه):'
                : 'Latest helper offers submitted in this community (request owners & staff can accept/decline below):'
              : isAr
              ? 'لا توجد عروض مساعدة حالياً. استعرض `/requests` لتقديم عرض.'
              : 'No helper offers right now. Browse `/requests` to submit an offer.',
          color: 0x10b981,
          fields
        }
      ],
      components: actionRows,
      flags: 64
    }
  };
}

function buildCommitmentsPayload(community: Community, linkedUser: User, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const access = resolveCommunityAccessForBot(db, linkedUser, community);
  const isStaff = Boolean(access.ok && access.isStaff);

  const commCommitments = db.commitments
    .filter(
      (c) =>
        c.communityId === community.id &&
        (c.committedById === linkedUser.id || c.expectingDeliveryId === linkedUser.id || isStaff)
    )
    .sort((a, b) => (a.status === 'active' ? -1 : 1) - (b.status === 'active' ? -1 : 1))
    .slice(0, 5);

  const fields = commCommitments.map((c) => {
    const byName = db.users.find((u) => u.id === c.committedById)?.name || c.committedById;
    const toName = db.users.find((u) => u.id === c.expectingDeliveryId)?.name || c.expectingDeliveryId;
    return {
      name: `📌 ${shortLabel(c.agreedWhat, 70)} [${c.status.toUpperCase()}]`,
      value: isAr ? `من **${byName}** إلى **${toName}**` : `From **${byName}** to **${toName}**`,
      inline: false
    };
  });

  const fulfillBtns = commCommitments
    .filter(
      (c) =>
        c.status === 'active' &&
        (c.committedById === linkedUser.id || c.expectingDeliveryId === linkedUser.id || isStaff)
    )
    .slice(0, 3)
    .map((c) => ({
      type: 2,
      style: 3,
      label: shortLabel(isAr ? `✅ إنجاز: ${c.agreedWhat}` : `✅ Fulfill: ${c.agreedWhat}`, 38),
      custom_id: `commit_ok:${c.id}`
    }));

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `📌 ${community.name} — التزامات PromiseGraph` : `📌 ${community.name} — PromiseGraph Commitments`,
          description:
            commCommitments.length > 0
              ? isAr
                ? 'اضغط على أي التزام نشط لتأكيد إتمامه:'
                : 'Tap any active commitment button below to mark it fulfilled:'
              : isAr
              ? 'لا توجد التزامات مسجلة في هذا المجتمع حالياً.'
              : 'No commitments recorded in this community yet.',
          color: 0x6366f1,
          fields
        }
      ],
      components: [
        ...(fulfillBtns.length > 0 ? [{ type: 1, components: fulfillBtns }] : []),
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: isAr ? '🎯 مهامي' : '🎯 My Tasks', custom_id: 'menu_mytasks' },
            buildSafeUrlButton(isAr ? '🌐 فتح مركز الويب' : '🌐 Open Web Hub', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildSwitchCommunityPayload(
  userComms: Community[],
  currentCommunityId: string | undefined,
  appUrl: string,
  isAr = false,
  isInGuild = false
) {
  const db = getDatabase();
  const formatCommTags = (c: Community) => {
    const tags: string[] = [];
    if (c.discordConfig?.connected) {
      tags.push(`DC${c.discordConfig.serverName ? `: ${c.discordConfig.serverName}` : ''}`);
    }
    if (c.telegramConfig?.connected) {
      tags.push(`TG${c.telegramConfig.groupTitle ? `: ${c.telegramConfig.groupTitle}` : ''}`);
    }
    return tags.join(' · ') || c.category;
  };

  if (userComms.length === 0) {
    return {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: isAr
          ? `⚠️ لا توجد مجتمعات مرتبطة بحسابك بعد. افتح ${appUrl} للانضمام أو إنشاء مجتمع.`
          : `⚠️ You are not a member of any community yet. Open ${appUrl} to join or create one.`,
        flags: 64
      }
    };
  }

  const currentComm = userComms.find((c) => c.id === currentCommunityId) || userComms[0];
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(currentComm, db.links)}`;

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? '🔄 اختيار الخادم أو المجموعة النشطة' : '🔄 Switch Active Server / Group',
          description: isAr
            ? `أنت عضو/مالك في **${userComms.length}** مساحة عمل.\n` +
              (isInGuild
                ? `الخادم الحالي لهذه القناة: **${currentComm.name}**\nاختر أي مساحة أدناه لفتح مركزها وتحديث خيارك الافتراضي في الخاص.`
                : `المساحة النشطة حالياً: **${currentComm.name}**\nاختر الخادم أو المجموعة من القائمة أدناه للتبديل فوراً:`)
            : `You have verified access to **${userComms.length}** workspace(s).\n` +
              (isInGuild
                ? `Current channel server: **${currentComm.name}**\nPick any server or group below to open its Hub & set your active DM workspace.`
                : `Active workspace: **${currentComm.name}**\nSelect any server or group below to switch immediately:`),
          color: 0x0ea5e9,
          fields: userComms.slice(0, 8).map((c) => ({
            name: `${c.id === currentComm.id ? '📍 ' : ''}${c.name}`,
            value: formatCommTags(c),
            inline: true
          }))
        }
      ],
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: 'select_switch_comm',
              placeholder: isAr ? 'اختر الخادم أو المجموعة...' : 'Select server or group...',
              options: userComms.slice(0, 25).map((c) => ({
                label: shortLabel(c.name, 80),
                value: c.id,
                description: shortLabel(formatCommTags(c), 90),
                default: c.id === currentComm.id
              }))
            }
          ]
        },
        {
          type: 1,
          components: [
            buildSafeUrlButton(isAr ? `🚀 فتح ${shortLabel(currentComm.name, 20)}` : `🚀 Open ${shortLabel(currentComm.name, 20)}`, hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildPortfolioPayload(community: Community, linkedUser: User, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const { items } = listBotPortfolioItems(community, linkedUser);
  const top = items.slice(0, 5);
  const fields = top.map((p) => ({
    name: `📁 ${shortLabel(p.title, 70)}`,
    value: `${p.roleDescription} • ${p.isPublic ? (isAr ? '🌐 عام' : '🌐 Public') : isAr ? '🔒 خاص' : '🔒 Private'}${p.featured ? ' · ⭐' : ''}`,
    inline: false
  }));
  const toggleBtns = top.slice(0, 2).map((p) => ({
    type: 2,
    style: p.isPublic ? 2 : 1,
    label: shortLabel(p.isPublic ? `🔒 ${p.title}` : `🌐 ${p.title}`, 34),
    custom_id: `port_tog_pub:${p.id}`
  }));

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `📁 سجل المخرجات — ${linkedUser.name}` : `📁 Outcome Portfolio — ${linkedUser.name}`,
          description:
            top.length > 0
              ? isAr ? 'مخرجاتك الموثقة في هذا المجتمع:' : 'Your verified outcomes & deliverables in this community:'
              : isAr ? 'لا توجد مخرجات منشورة بعد. اضغط إضافة مخرج أدناه.' : 'No portfolio items yet. Tap Add Outcome below.',
          color: 0x0ea5e9,
          fields
        }
      ],
      components: [
        ...(toggleBtns.length > 0 ? [{ type: 1, components: toggleBtns }] : []),
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: isAr ? '➕ إضافة مخرج' : '➕ Add Outcome', custom_id: 'menu_open_portfolio_modal' },
            buildSafeUrlButton(isAr ? '🌐 فتح في الويب' : '🌐 Open Web Portfolio', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildTrustPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const atts = (db.attestations || []).filter((a) => a.communityId === community.id).slice(0, 5);
  const fields = atts.map((a) => {
    const p1 = db.users.find((u) => u.id === a.partyOneId)?.name || a.partyOneId;
    const p2 = db.users.find((u) => u.id === a.partyTwoId)?.name || a.partyTwoId;
    return { name: `🛡️ ${shortLabel(a.relatedObjective, 70)} [${a.status}]`, value: `${p1} ↔ ${p2}`, inline: false };
  });

  const signBtns: any[] = [];
  if (linkedUser) {
    const pending = atts.find(
      (a) => a.status === 'pending' && (a.partyTwoId === linkedUser.id || linkedUser.id === community.ownerId)
    );
    if (pending) {
      signBtns.push(
        { type: 2, style: 3, label: isAr ? `✅ توقيع: ${shortLabel(pending.relatedObjective, 18)}` : `✅ Co-Sign: ${shortLabel(pending.relatedObjective, 18)}`, custom_id: `att_sign:${pending.id}` },
        { type: 2, style: 4, label: isAr ? '⚠️ اعتراض' : '⚠️ Dispute', custom_id: `att_disp:${pending.id}` }
      );
    }
  }

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🛡️ TrustGraph — ${community.name}` : `🛡️ TrustGraph Mutual Attestations — ${community.name}`,
          description: atts.length > 0 ? (isAr ? 'شهادات الثقة المتبادلة الموثقة:' : 'Peer-confirmed collaboration attestations:') : isAr ? 'لا توجد شهادات ثقة مسجلة بعد.' : 'No mutual attestations logged yet.',
          color: 0x6366f1,
          fields
        }
      ],
      components: [
        ...(signBtns.length > 0 ? [{ type: 1, components: signBtns }] : []),
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: isAr ? '➕ طلب شهادة ثقة' : '➕ Request Attestation', custom_id: 'menu_open_trust_modal' },
            { type: 2, style: 2, label: isAr ? '🛡️ درع الحماية (Shield)' : '🛡️ Shield Queue', custom_id: 'menu_shield' },
            buildSafeUrlButton(isAr ? '🌐 فتح في الويب' : '🌐 Web TrustGraph', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildDisputesPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const disputes = (db.disputes || []).filter((d) => d.communityId === community.id).slice(0, 5);
  const access = linkedUser ? resolveCommunityAccessForBot(db, linkedUser, community) : null;
  const isStaff = Boolean(access?.ok && (access.isReviewer || access.isStaff));

  const fields = disputes.map((d) => {
    const filer = db.users.find((u) => u.id === d.filedById)?.name || d.filedById;
    return {
      name: `⚖️ [${d.status.toUpperCase()}] ${shortLabel(d.reason, 65)}`,
      value: `${isAr ? 'بواسطة' : 'Filed by'}: **${filer}**`,
      inline: false
    };
  });

  const actionBtns: any[] = [];
  if (linkedUser) {
    const activeDisp = disputes.find((d) => d.status === 'open' || d.status === 'investigating' || d.status === 'appealed');
    if (activeDisp) {
      if (isStaff) {
        actionBtns.push({ type: 2, style: 3, label: isAr ? '✅ حل النزاع' : '✅ Resolve Dispute', custom_id: `disp_res:${activeDisp.id}` });
      }
      if (activeDisp.status !== 'appealed' && (activeDisp.filedById === linkedUser.id || isStaff)) {
        actionBtns.push({ type: 2, style: 1, label: isAr ? '📣 استئناف' : '📣 Appeal Dispute', custom_id: `disp_app:${activeDisp.id}` });
      }
    }
  }

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `⚖️ النزاعات والحوكمة — ${community.name}` : `⚖️ Community Disputes — ${community.name}`,
          description: disputes.length > 0 ? (isAr ? 'أحدث النزاعات المفتوحة وحالتها:' : 'Recent community disputes and governance status:') : isAr ? 'لا توجد نزاعات حالياً.' : 'No disputes filed in this community.',
          color: 0xef4444,
          fields
        }
      ],
      components: [
        ...(actionBtns.length > 0 ? [{ type: 1, components: actionBtns }] : []),
        {
          type: 1,
          components: [
            { type: 2, style: 4, label: isAr ? '⚖️ فتح نزاع جديد' : '⚖️ File Dispute', custom_id: 'menu_open_dispute_modal' },
            { type: 2, style: 2, label: isAr ? '🛡️ درع الحماية' : '🛡️ Shield', custom_id: 'menu_shield' },
            buildSafeUrlButton(isAr ? '🌐 فتح في الويب' : '🌐 Web Disputes', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildShieldPayload(community: Community, _linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const logs = (db.moderationActions || []).filter((m) => m.communityId === community.id).slice(0, 6);
  const fields = logs.map((m) => {
    const target = db.users.find((u) => u.id === m.targetUserId)?.name || m.targetUserId;
    return {
      name: `🛡️ [${m.action.toUpperCase()}] ${target}`,
      value: shortLabel(m.reason, 120),
      inline: false
    };
  });

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `🛡️ درع الحماية (Shield) — ${community.name}` : `🛡️ Community Shield Moderation — ${community.name}`,
          description: logs.length > 0 ? (isAr ? 'استخدم `/shield` لتنفيذ تحذير أو تعليق أو إعادة تفعيل:' : 'Run `/shield` to warn, suspend, or reinstate a member:') : isAr ? 'سجل الحماية نظيف.' : 'Clean safety ledger — no moderation actions recorded.',
          color: 0xf59e0b,
          fields
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: isAr ? '⚖️ عرض النزاعات' : '⚖️ View Disputes', custom_id: 'menu_disputes' },
            buildSafeUrlButton(isAr ? '🌐 فتح في الويب' : '🌐 Web Shield', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildKnowledgePayload(community: Community, appUrl: string, query?: string, isAr = false) {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const { articles, sourceCards } = searchBotKnowledge(community, query);
  const fields = [
    ...articles.slice(0, 4).map((a) => ({
      name: `📖 ${shortLabel(isAr && a.titleAr ? a.titleAr : a.title, 70)} [${a.category}]`,
      value: shortLabel(a.content, 140),
      inline: false
    })),
    ...sourceCards.slice(0, 2).map((s) => ({
      name: `🔗 ${shortLabel(s.factualClaim, 70)}`,
      value: s.primarySource,
      inline: false
    }))
  ];

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `📚 قاعدة المعرفة — ${community.name}` : `📚 Knowledge Base — ${community.name}`,
          description:
            fields.length > 0
              ? query ? (isAr ? `نتائج البحث عن: **${query}**` : `Search results for **${query}**`) : isAr ? 'الأدلة والمصادر الموثوقة:' : 'Verified guides & trusted source cards:'
              : isAr ? 'لا توجد مقالات مطابقة. اضغط نشر مقال أدناه.' : 'No matching articles found. Click Publish Article below.',
          color: 0x06b6d4,
          fields
        }
      ],
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: isAr ? '📝 نشر مقال معرفي' : '📝 Publish Article', custom_id: 'menu_open_knowledge_modal' },
            buildSafeUrlButton(isAr ? '🌐 فتح المعرفة على الويب' : '🌐 Web Knowledge', hubLink)
          ]
        }
      ],
      flags: 64
    }
  };
}

function buildExpertsPayload(community: Community, linkedUser: User | null, appUrl: string, isAr = false) {
  const db = getDatabase();
  const webExpertsUrl = `${appUrl}/?tab=member&subtab=experts`;
  const { experts } = listBotCommunityExperts(community);
  const topExperts = experts.slice(0, 4);
  const myProfile = linkedUser ? (db.expertProfiles || []).find((e) => e.communityId === community.id && e.memberId === linkedUser.id) : null;
  const fields = topExperts.map(({ profile, member }, idx) => {
    const isSelf = Boolean(linkedUser && profile.memberId === linkedUser.id);
    const takenSlots = new Set(
      (db.appointments || [])
        .filter((a) => a.communityId === community.id && a.expertProfileId === profile.id && ['requested', 'confirmed'].includes(a.status))
        .map((a) => a.requestedSlot)
    );
    const freeSlots = (profile.availableSlots || []).filter((s) => !takenSlots.has(s));
    return {
      name: `${idx + 1}. 👨‍🏫 ${member?.name || profile.memberId}${isSelf ? (isAr ? ' (أنت)' : ' (You)') : ''}`,
      value:
        `${isAr ? 'المهارات' : 'Skills'}: ${(profile.declaredSkills || []).slice(0, 4).join(', ') || '-'}\n` +
        `${isAr ? 'الأوقات المتاحة' : 'Open Slots'}: ${freeSlots.slice(0, 3).join(' · ') || (isAr ? 'محجوز بالكامل حالياً' : 'Currently booked')}`,
      inline: false
    };
  });

  const bookBtns = linkedUser
    ? topExperts
        .filter(({ profile }) => profile.memberId !== linkedUser.id)
        .slice(0, 4)
        .map(({ profile, member }) => ({
          type: 2,
          style: 3,
          label: shortLabel(isAr ? `📅 حجز: ${member?.name || 'خبير'}` : `📅 Book: ${member?.name || 'Expert'}`, 36),
          custom_id: `btn_book_expert:${profile.id}`
        }))
    : [];

  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      embeds: [
        {
          title: isAr ? `👨‍🏫 خبراء المجتمع — ${community.name}` : `👨‍🏫 Community Experts & Office Hours — ${community.name}`,
          description:
            topExperts.length > 0
              ? isAr
                ? 'اختر خبيراً لحجز جلسة 1:1 مباشرة، أو انشر/حدّث ملفك كخبير من الزر أدناه:'
                : 'Pick an expert to book a 1:1 slot directly, or publish/edit your own expert profile below:'
              : isAr
              ? 'لا يوجد خبراء منشورون بعد. اضغط نشر ملف الخبير للبدء.'
              : 'No expert profiles published yet. Click Publish Expert Profile below to offer office hours.',
          color: 0x10b981,
          fields
        }
      ],
      components: [
        ...(bookBtns.length > 0 ? [{ type: 1, components: bookBtns }] : []),
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 1,
              label: myProfile
                ? (isAr ? '✏️ تحديث ملفي كخبير' : '✏️ Edit My Expert Profile')
                : (isAr ? '👨‍🏫 نشر ملفي كخبير' : '👨‍🏫 Publish Expert Profile'),
              custom_id: 'btn_publish_expert'
            },
            buildSafeUrlButton(isAr ? '🌐 الخبراء على الويب' : '🌐 Web Experts', webExpertsUrl),
            { type: 2, style: 2, label: isAr ? '🏠 المركز' : '🏠 Hub', custom_id: 'menu_hub' }
          ]
        }
      ],
      flags: 64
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
        : String(discordUser.username || '').trim();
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

    const guildLocale = String(interaction.locale || interaction.guild_locale || '');
    const isAr = /^ar\b/i.test(guildLocale);
    const linkedUser = resolveLinkedBotUser(db, 'discord', discordUserId);
    const userComms = linkedUser ? getUserCommunitiesForBot(db, linkedUser.id) : [];
    const savedDcPref =
      linkedUser && !matchedByGuild
        ? dbOperations.getBotConversationState('discord', linkedUser.id, `pref_dc_${discordUserId}`)
        : null;
    const savedPrefCommId =
      typeof savedDcPref?.payload?.communityId === 'string' ? savedDcPref.payload.communityId : undefined;
    const community: Community | null = matchedByGuild
      ? matchedByGuild
      : linkedUser
        ? (savedPrefCommId ? userComms.find((c) => c.id === savedPrefCommId) : undefined) || userComms[0] || null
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
            content: isAr
              ? '⏸️ تم إيقاف ربط خادم Discord هذا مؤقتاً وفق حدود الخطة الحالية للمساحة.'
              : '⏸️ This Discord server connection is currently paused by the workspace active connection settings.',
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
                  title: isAr
                    ? `🤖 أوامر بوت Community OS${community ? ` (${community.name})` : ''}`
                    : `🤖 Community OS Bot Commands${community ? ` (${community.name})` : ''}`,
                  description: isAr
                    ? '• `/hub` — لوحة المجتمع التفاعلية والأزرار\n' +
                      '• `/switch` — التبديل بين الخوادم والمجموعات المرتبطة\n' +
                      '• `/requests` — تصفح الطلبات وتقديم عروض المساعدة\n' +
                      '• `/offers` — استعراض وقبول عروض المساعدة\n' +
                      '• `/help-request` — إنشاء طلب مساعدة (نافذة أو أمر مباشر)\n' +
                      '• `/tasks` — تصفح المهام والتطوع وتوثيق الإثبات\n' +
                      '• `/mytasks` — عرض خاص لمهامك\n' +
                      '• `/commitments` — عرض وتأكيد التزاماتك\n' +
                      '• `/mycontributions` — عرض خاص لمساهماتك وعروضك\n' +
                      '• `/passport` & `/portfolio` — جواز العضو وسجل المخرجات\n' +
                      '• `/contribution` — إرسال إثبات مساهمة\n' +
                      '• `/trust`, `/disputes`, `/shield` — الثقة والنزاعات والحماية\n' +
                      '• `/knowledge` — قاعدة المعرفة والمصادر الموثوقة\n' +
                      '• `/experts` — تصفح الخبراء وحجز جلسة 1:1\n' +
                      '• `/polls` & `/poll` — التصويتات وإنشاء قرار جديد\n' +
                      '• `/events` & `/event-create` — الفعاليات وجدولة حدث جديد\n' +
                      '• `/discover`, `/checkin`, `/qotd`, `/kudos`, `/leaderboard` — تجربة المجتمع والتحديات والشكر\n' +
                      '• `/notifications` — صندوق الإشعارات الخاص\n' +
                      '• `/sync-roles` — مزامنة أدوار Discord من المجتمع والمهارات الموثقة\n' +
                      '• `/info` — ملخص المجتمع وقوانينه\n' +
                      '• `/connect` — ربط حساب Discord بملف Community OS\n' +
                      '• `/status` — فحص حالة البوت والمزامنة'
                    : '• `/hub` — Community dashboard summary & buttons\n' +
                      '• `/switch` — Switch active community across linked servers & groups\n' +
                      '• `/requests` — Browse open requests & offer help\n' +
                      '• `/offers` — Inspect open helper offers & accept/decline\n' +
                      '• `/help-request` — Create a help request (modal or inline)\n' +
                      '• `/tasks` — Inspect open tasks, volunteer & submit evidence\n' +
                      '• `/mytasks` — Private ephemeral list of your tasks\n' +
                      '• `/commitments` — View & fulfill active PromiseGraph commitments\n' +
                      '• `/mycontributions` — Private ephemeral requests, offers & contributions\n' +
                      '• `/passport` & `/portfolio` — Member Passport & Outcome Portfolio\n' +
                      '• `/contribution` — Submit deliverable evidence\n' +
                      '• `/trust`, `/disputes`, `/shield` — TrustGraph, Disputes & Community Shield\n' +
                      '• `/knowledge` — Search & publish knowledge base guides\n' +
                      '• `/experts` — Browse community experts & book 1:1 office hours\n' +
                      '• `/polls` & `/poll` — Vote & create Poll2Plan decisions\n' +
                      '• `/events` & `/event-create` — View events, RSVP & schedule events\n' +
                      '• `/discover`, `/checkin`, `/qotd`, `/kudos`, `/leaderboard` — Play, check-in & recognition\n' +
                      '• `/notifications` — Private unread inbox notifications\n' +
                      '• `/sync-roles` — Sync Discord server roles & verified skill roles\n' +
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
                data: { content: isAr ? `❌ **فشل التحقق:** ${verifyRes.message}` : `❌ **Verification Failed:** ${verifyRes.message}`, flags: 64 }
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
          if (community && community.discordConfig?.autoRoleSync !== false) {
            await syncDiscordMemberRoles({ community, user: verifyRes.user, explicitEnv: env }).catch(() => {});
          }
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: isAr
                  ? `✅ **تم ربط حساب Discord!** ملف **${verifyRes.user.name}** متزامن الآن مع المعرف \`${discordUserId}\`.`
                  : `✅ **Discord Account Linked!** Profile **${verifyRes.user.name}** is now synced with Discord ID \`${discordUserId}\`.`,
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
                content: isAr
                  ? `✅ حساب Discord (<@${discordUserId}>) مربوط بالفعل بـ **${linkedUser.name}**.`
                  : `✅ Your Discord (<@${discordUserId}>) is already linked to **${linkedUser.name}**.`,
                flags: 64
              }
            },
            { communityId: community?.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/connect' }
          );
        }
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, 'Connect', isAr), {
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
                  title: isAr ? '🟢 حالة بوابة Community OS في Discord' : '🟢 Community OS Discord Gateway Status',
                  fields: [
                    { name: isAr ? 'المجتمع النشط' : 'Active Community', value: community ? `${community.name} (\`${community.id}\`)` : isAr ? 'غير مربوط' : 'Not linked', inline: true },
                    { name: isAr ? 'حسابك' : 'Profile', value: linkedUser ? `✅ ${linkedUser.name}` : isAr ? '⚠️ غير مربوط (`/connect`)' : '⚠️ Not linked (`/connect`)', inline: true },
                    { name: isAr ? 'رابط المركز' : 'Hub URL', value: community ? `${appUrl}/l/${getCommunityHubSlug(community, db.links)}` : appUrl, inline: false }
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
      if (!linkedUser && !['hub', 'requests', 'tasks', 'events', 'polls', 'knowledge', 'info', 'discover', 'leaderboard'].includes(cmdName)) {
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, `/${cmdName}`, isAr), {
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
                ? isAr
                  ? `⚠️ لست عضواً في أي مجتمع بعد. افتح ${appUrl} للانضمام أو إنشاء مجتمع.`
                  : `⚠️ You are not a member of any Community OS community yet. Open ${appUrl} to join or create one.`
                : isAr
                ? `🔒 اربط حسابك أولاً عبر \`/connect\`.`
                : `🔒 Link your Community OS profile first via \`/connect\`.`,
              flags: 64
            }
          },
          { userId: linkedUser?.id, discordUserId, type: 'command', actionName: `/${cmdName}`, status: 'rejected' }
        );
      }

      if (['hub', 'help-request', 'contribution', 'poll', 'portfolio', 'trust', 'disputes', 'event-create', 'checkin', 'qotd', 'kudos'].includes(cmdName)) {
        const mamCmd = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
        return finalizeAndRespond(buildHubPayload(community, linkedUser, appUrl, isAr, userComms.length), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/hub'
        });
      }

      if (cmdName === 'community') {
        const publicUrl = community.slug ? `${appUrl}/community/${encodeURIComponent(community.slug)}` : appUrl;
        const baseHub = buildHubPayload(community, linkedUser, appUrl, isAr, userComms.length) as any;
        const membersCount = (db.memberships || []).filter(
          (m) => m.communityId === community.id && (!m.status || m.status === 'verified')
        ).length;
        const outcomesCount = (db.outcomes || []).filter(
          (o) => o.communityId === community.id && o.confirmationStatus === 'verified'
        ).length;
        const openReqs = (db.requests || []).filter(
          (r) => r.communityId === community.id && r.status === 'open'
        ).length;
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [
                {
                  title: `🌐 ${community.name}`,
                  description: `${community.description || ''}\n\n• **${isAr ? 'الأعضاء الموثقون' : 'Verified Members'}**: ${membersCount}\n• **${isAr ? 'طلبات مفتوحة' : 'Open Requests'}**: ${openReqs}\n• **${isAr ? 'نتائج موثقة' : 'Verified Outcomes'}**: ${outcomesCount}\n\n🔗 ${publicUrl}`,
                  color: 0x6366f1
                }
              ],
              components: baseHub?.data?.components || [
                {
                  type: 1,
                  components: [{ type: 2, style: 5, label: isAr ? 'صفحة المجتمع العامة' : 'Open Public Page', url: publicUrl }]
                }
              ]
            }
          },
          {
            communityId: community.id,
            userId: linkedUser?.id,
            discordUserId,
            type: 'command',
            actionName: '/community'
          }
        );
      }

      if (cmdName === 'switch' && linkedUser) {
        return finalizeAndRespond(
          buildSwitchCommunityPayload(userComms, community.id, appUrl, isAr, Boolean(guildId)),
          {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'command',
            actionName: '/switch'
          }
        );
      }

      if (cmdName === 'requests' || cmdName === 'offer') {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildRequestsPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: `/${cmdName}`
        });
      }

      if (cmdName === 'tasks') {
        if (!isBotServiceEnabled(community, 'discord', 'tasks')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المهام معطلة في إعدادات البوت.' : '⚠️ Tasks are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildTasksPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/tasks'
        });
      }

      if (cmdName === 'events') {
        if (!isBotServiceEnabled(community, 'discord', 'events')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildEventsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/events'
        });
      }

      if (cmdName === 'polls') {
        return finalizeAndRespond(buildPollsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/polls'
        });
      }

      if (cmdName === 'poll' && linkedUser) {
        const q = String(options.question || '').trim();
        const optsRaw = String(options.options || '').trim();
        if (!q || !optsRaw) {
          return finalizeAndRespond(
            {
              type: 9,
              data: {
                custom_id: 'modal_poll_create',
                title: isAr ? 'إنشاء تصويت Poll2Plan جديد' : 'Create New Poll2Plan Decision',
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'question',
                        label: isAr ? 'سؤال التصويت' : 'Poll Question',
                        style: 1,
                        min_length: 4,
                        max_length: 140,
                        required: true,
                        placeholder: isAr ? 'ما أولويتنا للأسبوع القادم؟' : 'What should our next community sprint focus on?'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'options',
                        label: isAr ? 'الخيارات (خيار في كل سطر أو مفصولة بفاصلة)' : 'Options (one per line or comma-separated)',
                        style: 2,
                        min_length: 3,
                        max_length: 400,
                        required: true,
                        placeholder: 'Option A, Option B, Option C'
                      }
                    ]
                  }
                ]
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/poll:modal' }
          );
        }
        const parsedOpts = optsRaw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
        if (parsedOpts.length < 2) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⚠️ أدخل خيارين على الأقل مفصولين بفاصلة.' : '⚠️ Please provide at least 2 comma-separated options.', flags: 64 }
          });
        }
        const createdPoll = dbOperations.createPoll({
          communityId: community.id,
          creatorId: linkedUser.id,
          question: q,
          alternatives: parsedOpts.map((t) => ({ text: t }))
        });
        return finalizeAndRespond(buildPollsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: `/poll:${createdPoll.id}`
        });
      }

      if (cmdName === 'info') {
        return finalizeAndRespond(buildCommunityInfoPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/info'
        });
      }

      if (cmdName === 'mytasks' && linkedUser) {
        return finalizeAndRespond(buildMyTasksPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/mytasks'
        });
      }

      if (cmdName === 'mycontributions' && linkedUser) {
        return finalizeAndRespond(buildMyContributionsPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/mycontributions'
        });
      }

      if (cmdName === 'offers' && linkedUser) {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⚠️ طلبات المساعدة والعروض معطلة في إعدادات البوت.' : '⚠️ Help Requests & Offers are disabled in Discord bot settings.', flags: 64 }
          });
        }
        return finalizeAndRespond(buildOffersPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/offers'
        });
      }

      if (cmdName === 'commitments' && linkedUser) {
        return finalizeAndRespond(buildCommitmentsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/commitments'
        });
      }

      if (cmdName === 'notifications' && linkedUser) {
        return finalizeAndRespond(buildNotificationsPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/notifications'
        });
      }

      if (cmdName === 'sync-roles' && linkedUser) {
        const syncRes = await syncDiscordMemberRoles({ community, user: linkedUser, explicitEnv: env });
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: syncRes.skippedReason
                ? `ℹ️ ${syncRes.skippedReason}`
                : syncRes.ok
                ? isAr
                  ? `✅ تمت مزامنة أدوار Discord لحسابك **${linkedUser.name}** (أُضيف: ${syncRes.added.length} | أُزيل: ${syncRes.removed.length}).`
                  : `✅ Discord roles synced for **${linkedUser.name}** (Added: ${syncRes.added.length} | Removed: ${syncRes.removed.length}).`
                : `⚠️ ${syncRes.errors.join('; ') || 'Role sync failed.'}`,
              flags: 64
            }
          },
          {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'command',
            actionName: '/sync-roles',
            status: syncRes.ok ? 'ok' : 'error',
            errorMessage: syncRes.errors.join('; ') || undefined
          }
        );
      }

      if ((cmdName === 'passport' || cmdName === 'profile') && linkedUser) {
        const base = buildPassportPayload(community, linkedUser, appUrl, isAr) as any;
        if (cmdName === 'profile' && base?.data) {
          const canHelp = linkedUser.passport?.canHelpWith || [];
          const needsHelp = linkedUser.passport?.needsHelpWith || [];
          const achUrl = `${appUrl}/achievement/${encodeURIComponent(linkedUser.id)}`;
          const recUrl = `${appUrl}/recap/${encodeURIComponent(linkedUser.id)}`;
          const extra = [
            canHelp.length ? `🤝 **${isAr ? 'أستطيع المساعدة في' : 'Can help with'}:** ${canHelp.join(', ')}` : '',
            needsHelp.length ? `🙋 **${isAr ? 'أحتاج مساعدة في' : 'Needs help with'}:** ${needsHelp.join(', ')}` : '',
            `🔗 [Achievement Card](${achUrl}) • [Weekly Recap](${recUrl})`
          ]
            .filter(Boolean)
            .join('\n');
          if (Array.isArray(base.data.embeds) && base.data.embeds[0]) {
            base.data.embeds[0].description = `${base.data.embeds[0].description || ''}\n\n${extra}`.trim();
          }
        }
        return finalizeAndRespond(base, {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: `/${cmdName}`
        });
      }

      if ((cmdName === 'help-request' || cmdName === 'request') && linkedUser) {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({
            type: 4,
            data: {
              content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.',
              flags: 64
            }
          });
        }
        const title = String(options.title || '').trim();
        if (!title) {
          // Open Interactive Discord Modal
          return finalizeAndRespond(
            {
              type: 9,
              data: {
                custom_id: 'modal_help_request',
                title: isAr ? 'طلب مساعدة NeedSignal جديد' : 'New NeedSignal Help Request',
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'title',
                        label: isAr ? 'عنوان الطلب' : 'Request Title',
                        style: 1,
                        min_length: 4,
                        max_length: 120,
                        required: true,
                        placeholder: isAr ? 'مثال: مراجعة وتدقيق نظام الإشعارات' : 'e.g., Audit webhook retry queue'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'description',
                        label: isAr ? 'الوصف والتفاصيل' : 'Detailed Description',
                        style: 2,
                        min_length: 8,
                        max_length: 1200,
                        required: true,
                        placeholder: isAr ? 'اشرح السياق والمخرجات المطلوبة...' : 'Describe context, scope, and expected deliverables...'
                      }
                    ]
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: 'skills',
                        label: isAr ? 'المهارات المطلوبة (مفصولة بفاصلة)' : 'Skills Needed (comma-separated)',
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
                        label: isAr ? 'الأولوية (low / medium / high / urgent)' : 'Priority (low / medium / high / urgent)',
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
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
                  title: isAr ? `✅ تم نشر طلب المساعدة: ${res.request.title}` : `✅ Help Request Published: ${res.request.title}`,
                  description: isAr
                    ? `الأولوية: \`${res.request.priority.toUpperCase()}\` • متزامن مع ${community.name}.`
                    : `Priority: \`${res.request.priority.toUpperCase()}\` • Synced to ${community.name} Web Hub.`,
                  color: 0x10b981
                }
              ],
              components: [
                {
                  type: 1,
                  components: [{ type: 2, style: 1, label: isAr ? '🤝 تقديم عرض مساعدة' : '🤝 Offer Help', custom_id: `offer_req:${res.request.id}` }]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/help-request' }
        );
      }

      if ((cmdName === 'contribution' || cmdName === 'contribute') && linkedUser) {
        if (!isBotServiceEnabled(community, 'discord', 'contributions')) {
          return finalizeAndRespond({
            type: 4,
            data: {
              content: isAr ? '⚠️ توثيق المساهمات معطل في إعدادات البوت.' : '⚠️ Contributions are disabled in Discord bot settings.',
              flags: 64
            }
          });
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
                title: taskId
                  ? isAr ? 'إرسال إثبات المهمة' : 'Submit Task Evidence'
                  : isAr ? 'تسجيل مساهمة مجتمعية' : 'Submit Community Contribution',
                components: [
                  ...(!taskId
                    ? [
                        {
                          type: 1,
                          components: [
                            {
                              type: 4,
                              custom_id: 'title',
                              label: isAr ? 'عنوان المساهمة' : 'Contribution Title',
                              style: 1,
                              min_length: 4,
                              max_length: 120,
                              required: true,
                              placeholder: isAr ? 'مثال: توثيق فحص النظام' : 'e.g., Deployed Discord Bot Health Check'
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
                        label: isAr ? 'رابط الإثبات العام (HTTPS)' : 'Public HTTPS Evidence URL',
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
                        label: isAr ? 'ملخص الإنجاز' : 'Deliverable Summary',
                        style: 2,
                        required: false,
                        placeholder: isAr ? 'ملخص العمل المنجز...' : 'Summary of work completed...'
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
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
                  title: isAr ? `✅ تم تسجيل المساهمة: ${res.contribution.title}` : `✅ Contribution Logged: ${res.contribution.title}`,
                  description: isAr ? `الحالة: \`pending\` • الإثبات: ${evidenceUrl}` : `Status: \`pending\` • Evidence: ${evidenceUrl}`,
                  color: 0x10b981
                }
              ],
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: isAr ? '✅ اعتماد' : '✅ Approve', custom_id: `review_contrib:verify:${res.contribution.id}` },
                    { type: 2, style: 1, label: isAr ? '📝 طلب توضيح' : '📝 Request Info', custom_id: `review_contrib:info:${res.contribution.id}` },
                    { type: 2, style: 4, label: isAr ? '❌ رفض' : '❌ Reject', custom_id: `review_contrib:reject:${res.contribution.id}` }
                  ]
                }
              ]
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/contribution' }
        );
      }

      if (cmdName === 'portfolio' && linkedUser) {
        const titleOpt = String(options.title || '').trim();
        if (titleOpt) {
          const res = await createBotPortfolioItem({
            community,
            actor: linkedUser,
            title: titleOpt,
            deliveredResult: String(options.result || titleOpt),
            evidenceUrl: String(options.evidence_url || '').trim() || undefined,
            platform: 'discord',
            externalUserId: discordUserId,
            scopeKey: guildId ? `discord:${guildId}` : undefined,
            explicitEnv: env
          });
          if (!res.ok) {
            return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
          }
        }
        return finalizeAndRespond(buildPortfolioPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/portfolio'
        });
      }

      if (cmdName === 'trust' && linkedUser) {
        const counterparty = String(options.counterparty || '').trim();
        const objective = String(options.objective || '').trim();
        const statement = String(options.statement || '').trim();
        if (counterparty) {
          if (!objective || !statement) {
            return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ حدد الهدف ونص الشهادة مع اسم الطرف الآخر.' : '⚠️ Provide counterparty, objective, and statement.', flags: 64 } });
          }
          const res = await createBotTrustAttestation({
            community,
            actor: linkedUser,
            counterpartyIdentifier: counterparty,
            objective,
            statement,
            platform: 'discord',
            externalUserId: discordUserId,
            scopeKey: guildId ? `discord:${guildId}` : undefined,
            explicitEnv: env
          });
          if (!res.ok) {
            return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
          }
        }
        return finalizeAndRespond(buildTrustPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/trust'
        });
      }

      if (cmdName === 'disputes' && linkedUser) {
        const reasonOpt = String(options.reason || '').trim();
        if (reasonOpt) {
          const res = await fileBotDispute({
            community,
            actor: linkedUser,
            reason: reasonOpt,
            contributionId: String(options.contribution_id || '').trim() || undefined,
            platform: 'discord',
            externalUserId: discordUserId,
            scopeKey: guildId ? `discord:${guildId}` : undefined,
            explicitEnv: env
          });
          if (!res.ok) {
            return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
          }
        }
        return finalizeAndRespond(buildDisputesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/disputes'
        });
      }

      if (cmdName === 'shield' && linkedUser) {
        const actionOpt = String(options.action || '').trim() as 'warn' | 'suspend' | 'reinstate' | '';
        const targetOpt = String(options.target || '').trim();
        if (actionOpt && targetOpt) {
          const res = await moderateBotMember({
            community,
            actor: linkedUser,
            targetIdentifier: targetOpt,
            action: actionOpt,
            reason: String(options.reason || `Shield ${actionOpt} via Discord`).trim(),
            explicitEnv: env
          });
          if (!res.ok) {
            return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
          }
        }
        return finalizeAndRespond(buildShieldPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/shield'
        });
      }

      if (cmdName === 'knowledge') {
        const q = String(options.query || '').trim() || undefined;
        return finalizeAndRespond(buildKnowledgePayload(community, appUrl, q, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/knowledge'
        });
      }

      if (cmdName === 'experts') {
        const expertOpt = String(options.expert || '').trim();
        const slotOpt = String(options.slot || '').trim();
        const topicOpt = String(options.topic || '').trim();
        if (expertOpt && slotOpt && linkedUser) {
          const res = await bookBotExpertAppointment({
            community,
            actor: linkedUser,
            expertProfileIdOrMember: expertOpt,
            requestedSlot: slotOpt,
            topic: topicOpt || (isAr ? 'جلسة استشارة 1:1' : '1:1 Office Hours'),
            platform: 'discord',
            externalUserId: discordUserId,
            scopeKey: guildId ? `discord:${guildId}` : undefined,
            explicitEnv: env
          });
          if (!res.ok) {
            return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
          }
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: isAr
                  ? `✅ تم تأكيد جلسة 1:1 مع **${res.expertName}** (${res.appointment.requestedSlot}) حول: *${res.appointment.topic}*`
                  : `✅ Confirmed 1:1 session with **${res.expertName}** (${res.appointment.requestedSlot}) on: *${res.appointment.topic}*`,
                flags: 64
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/experts:book' }
          );
        }
        return finalizeAndRespond(buildExpertsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/experts'
        });
      }

      if (cmdName === 'event-create' && linkedUser) {
        if (!isBotServiceEnabled(community, 'discord', 'events')) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in Discord bot settings.', flags: 64 }
          });
        }
        const cmdAccess = resolveCommunityAccessForBot(db, linkedUser, community, {
          autoJoinIfExternalGroup: Boolean(guildId),
          platform: 'discord'
        });
        if (!cmdAccess.ok || !['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(cmdAccess.role)) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⛔ صلاحية المنظم أو المشرف مطلوبة لجدولة فعالية.' : '⛔ Event organizer or staff role required to schedule events.', flags: 64 }
          });
        }
        const titleOpt = String(options.title || '').trim();
        if (!titleOpt) {
          return finalizeAndRespond({
            type: 9,
            data: {
              custom_id: 'modal_event_create',
              title: isAr ? 'جدولة فعالية جديدة' : 'Schedule Community Event',
              components: [
                { type: 1, components: [{ type: 4, custom_id: 'title', label: isAr ? 'عنوان الفعالية' : 'Event Title', style: 1, min_length: 3, max_length: 120, required: true }] },
                { type: 1, components: [{ type: 4, custom_id: 'date', label: isAr ? 'التاريخ والوقت (YYYY-MM-DD HH:mm)' : 'Date & Time (YYYY-MM-DD HH:mm)', style: 1, required: true, value: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16).replace('T', ' ') }] },
                { type: 1, components: [{ type: 4, custom_id: 'location', label: isAr ? 'المكان أو الرابط' : 'Location / Voice Channel', style: 1, required: true, value: 'Community Hub' }] },
                { type: 1, components: [{ type: 4, custom_id: 'description', label: isAr ? 'الوصف' : 'Description', style: 2, required: false }] }
              ]
            }
          });
        }
        const res = await createBotEvent({
          community,
          actor: linkedUser,
          title: titleOpt,
          date: String(options.date || '').trim(),
          location: String(options.location || 'Community Hub').trim(),
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildEventsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/event-create'
        });
      }

      if (cmdName === 'discover') {
        return finalizeAndRespond(buildDiscoverPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/discover'
        });
      }

      if (cmdName === 'leaderboard') {
        return finalizeAndRespond(buildDiscoverLeaderboardPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'command',
          actionName: '/leaderboard'
        });
      }

      if (cmdName === 'checkin' && linkedUser) {
        const res = performDailyCheckIn({
          communityId: community.id,
          userId: linkedUser.id,
          note: String(options.note || '').trim() || undefined
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: res.alreadyCheckedIn
                ? isAr
                  ? `✅ تم تسجيل حضورك اليوم مسبقاً (السلسلة: ${res.checkIn.streakCount} يوم).`
                  : `✅ Already checked in today! Current streak: **${res.checkIn.streakCount} day(s)**.`
                : isAr
                ? `☀️ تم تسجيل حضورك اليومي! السلسلة: **${res.checkIn.streakCount}** يوم.`
                : `☀️ Daily check-in recorded! Streak: **${res.checkIn.streakCount} day(s)**.`,
              flags: 64
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/checkin' }
        );
      }

      if (cmdName === 'qotd' && linkedUser) {
        const ansOpt = String(options.answer || '').trim();
        if (ansOpt) {
          const res = submitQotdAnswer({ communityId: community.id, userId: linkedUser.id, answer: ansOpt });
          if (!res.ok) {
            return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
          }
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: isAr
                  ? `✅ تم حفظ إجابتك على سؤال اليوم:\n> ${res.response.answer}`
                  : `✅ Question of the Day answer saved:\n> ${res.response.answer}`,
                flags: 64
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/qotd' }
          );
        }
        const state = buildCommunityExperienceState(community.id, linkedUser.id);
        if (state?.qotd.myResponse) {
          return finalizeAndRespond(
            {
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: isAr
                  ? `💬 **سؤال اليوم:** *${state.qotd.prompt.promptAr || state.qotd.prompt.prompt}*\n\n✅ إجابتك: "${state.qotd.myResponse.answer}"`
                  : `💬 **Question of the Day:** *${state.qotd.prompt.prompt}*\n\n✅ Your answer: "${state.qotd.myResponse.answer}"`,
                flags: 64
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'command', actionName: '/qotd' }
          );
        }
        if (!state || !state.settings.enabled) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? 'ℹ️ طبقة اكتشف والعب معطلة حالياً في هذا المجتمع.' : 'ℹ️ Discover & Play is currently paused in this community.', flags: 64 }
          });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_qotd_answer',
            title: isAr ? 'إجابة سؤال اليوم' : 'Question of the Day',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'answer',
                    label: shortLabel(
                      isAr
                        ? state?.qotd.prompt.promptAr || state?.qotd.prompt.prompt || 'إجابتك'
                        : state?.qotd.prompt.prompt || 'Your Answer',
                      45
                    ),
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

      if (cmdName === 'kudos' && linkedUser) {
        return finalizeAndRespond(buildDiscoverKudosPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'command',
          actionName: '/kudos'
        });
      }

      // Explicit Unknown Command Error (Never claim success for unsupported commands)
      return finalizeAndRespond(
        {
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: isAr
              ? `❌ الأمر \`/${cmdName}\` غير معروف. أرسل \`/help\` لعرض الأوامر المدعومة.`
              : `❌ Unknown command \`/${cmdName}\`. Run \`/help\` to see supported Community OS commands.`,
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
          linkedUser ? { type: 4, data: { content: isAr ? `انضم إلى مجتمع عبر ${appUrl} أولاً.` : `Join a community at ${appUrl} first.`, flags: 64 } } : buildUnlinkedProfileResponse(appUrl, undefined, isAr),
          { userId: linkedUser?.id, discordUserId, type: interactionLogType, actionName: customId, status: 'rejected' }
        );
      }

      if (linkedUser) {
        const compAccess = resolveCommunityAccessForBot(db, linkedUser, community, {
          autoJoinIfExternalGroup: Boolean(guildId),
          platform: 'discord'
        });
        if (!compAccess.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⛔ ${compAccess.error}`, flags: 64 } });
        }
      }

      if (customId === 'menu_hub' || customId === 'btn_hub') {
        const hubPayload = buildHubPayload(community, linkedUser, appUrl, isAr, userComms.length);
        return finalizeAndRespond(
          { ...hubPayload, data: { ...hubPayload.data, flags: 64 } },
          {
            communityId: community.id,
            userId: linkedUser?.id,
            discordUserId,
            type: interactionLogType,
            actionName: customId
          }
        );
      }
      if (customId === 'menu_requests' || customId === 'btn_requests') {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildRequestsPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }
      if (customId === 'menu_tasks' || customId === 'btn_tasks') {
        if (!isBotServiceEnabled(community, 'discord', 'tasks')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المهام معطلة في إعدادات البوت.' : '⚠️ Tasks are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildTasksPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }
      if (customId === 'menu_events') {
        if (!isBotServiceEnabled(community, 'discord', 'events')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildEventsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_events'
        });
      }
      if (customId === 'menu_polls') {
        return finalizeAndRespond(buildPollsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_polls'
        });
      }
      if (customId === 'menu_info') {
        return finalizeAndRespond(buildCommunityInfoPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_info'
        });
      }
      if (customId === 'menu_knowledge') {
        return finalizeAndRespond(buildKnowledgePayload(community, appUrl, undefined, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_knowledge'
        });
      }
      if (customId === 'menu_experts') {
        return finalizeAndRespond(buildExpertsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_experts'
        });
      }
      if (customId === 'menu_discover') {
        return finalizeAndRespond(buildDiscoverPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_discover'
        });
      }
      if (customId === 'dexp_lb') {
        return finalizeAndRespond(buildDiscoverLeaderboardPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_lb'
        });
      }
      if (customId === 'dexp_chl') {
        return finalizeAndRespond(buildDiscoverChallengesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_chl'
        });
      }
      if (customId === 'btn_publish_expert') {
        if (!linkedUser) {
          return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, 'Publish Expert Profile', isAr));
        }
        const existingProfile = (db.expertProfiles || []).find(
          (e) => e.communityId === community.id && e.memberId === linkedUser.id
        );
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_expert_publish',
            title: isAr ? 'نشر / تحديث ملف الخبير' : 'Publish / Edit Expert Profile',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'skills',
                    label: isAr ? 'المهارات (مفصولة بفاصلة)' : 'Expert Skills (comma-separated)',
                    style: 1,
                    required: true,
                    value: existingProfile?.declaredSkills?.join(', ') || undefined,
                    placeholder: 'TypeScript, Architecture, Product'
                  }
                ]
              },
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'slots',
                    label: isAr ? 'الأوقات المتاحة (مفصولة بفاصلة)' : 'Available Slots (comma-separated)',
                    style: 1,
                    required: true,
                    value: existingProfile?.availableSlots?.join(', ') || undefined,
                    placeholder: 'Tue 18:00 UTC, Thu 16:00 UTC'
                  }
                ]
              },
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'hours',
                    label: isAr ? 'الساعات المتاحة أسبوعياً' : 'Hours Available Per Week',
                    style: 1,
                    required: false,
                    value: existingProfile ? String(existingProfile.availableHoursPerWeek) : '3'
                  }
                ]
              },
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'bio',
                    label: isAr ? 'نبذة عن خبرتك' : 'Experience Bio',
                    style: 2,
                    required: true,
                    value: existingProfile?.experienceBio || undefined
                  }
                ]
              }
            ]
          }
        });
      }

      if (customId.startsWith('btn_book_expert:')) {
        if (!linkedUser) {
          return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, 'Book Expert', isAr));
        }
        const profileId = customId.slice('btn_book_expert:'.length);
        const profile = (db.expertProfiles || []).find((e) => e.id === profileId && e.communityId === community.id);
        if (!profile) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ ملف الخبير غير موجود.' : '❌ Expert profile not found in this community.', flags: 64 } });
        }
        if (profile.memberId === linkedUser.id) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ لا يمكنك حجز موعد مع نفسك.' : '⚠️ You cannot book an office-hours appointment with yourself.', flags: 64 } });
        }
        const takenSlots = new Set(
          (db.appointments || [])
            .filter((a) => a.communityId === community.id && a.expertProfileId === profile.id && ['requested', 'confirmed'].includes(a.status))
            .map((a) => a.requestedSlot)
        );
        const availableSlots = (profile.availableSlots || []).filter((s) => !takenSlots.has(s));
        if (availableSlots.length === 0) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⚠️ جميع أوقات هذا الخبير محجوزة حالياً.' : '⚠️ All slots for this expert are currently booked.', flags: 64 }
          });
        }
        const defaultSlot = availableSlots[0];
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_expert_book:${profile.id}`,
            title: isAr ? 'حجز جلسة خبير 1:1' : 'Book 1:1 Office Hours',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'slot',
                    label: shortLabel(isAr ? `الموعد (${availableSlots.slice(0, 2).join(' | ')})` : `Slot (${availableSlots.slice(0, 2).join(' | ')})`, 45),
                    style: 1,
                    required: true,
                    value: defaultSlot
                  }
                ]
              },
              { type: 1, components: [{ type: 4, custom_id: 'topic', label: isAr ? 'موضوع الجلسة' : 'Session Topic', style: 2, min_length: 4, max_length: 240, required: true }] }
            ]
          }
        });
      }

      // Select Menu: Task Detail
      if (customId === 'select_task_detail' && selectedValue) {
        if (!isBotServiceEnabled(community, 'discord', 'tasks')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المهام معطلة في إعدادات البوت.' : '⚠️ Tasks are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildTaskDetailPayload(community, selectedValue, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser?.id,
          discordUserId,
          type: 'select',
          actionName: `select_task_detail:${selectedValue}`
        });
      }
      if (customId.startsWith('task_detail:')) {
        if (!isBotServiceEnabled(community, 'discord', 'tasks')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المهام معطلة في إعدادات البوت.' : '⚠️ Tasks are disabled in Discord bot settings.', flags: 64 } });
        }
        const tid = customId.slice('task_detail:'.length);
        return finalizeAndRespond(buildTaskDetailPayload(community, tid, appUrl, isAr), {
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
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ المهمة غير موجودة في هذا المجتمع.' : '❌ Task not found in this community.', flags: 64 } });
        }
        const contrib = db.contributions.find((c) => c.relatedTaskId === task.id);
        const assignee = task.assigneeId
          ? db.users.find((u) => u.id === task.assigneeId)?.name || task.assigneeId
          : isAr ? 'غير مسندة' : 'Unassigned';
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: isAr
                ? `📊 **الحالة — ${task.title}**\n` +
                  `• **حالة المهمة**: \`${task.status}\`\n` +
                  `• **المسؤول**: ${assignee}\n` +
                  `• **الإثبات**: ${contrib ? `\`${contrib.reviewStatus}\` (${contrib.evidence[0]?.url || ''})` : 'لم يُرسل إثبات بعد'}`
                : `📊 **Status — ${task.title}**\n` +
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
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, undefined, isAr), {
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
        customId === 'menu_open_portfolio_modal' ||
        customId === 'menu_open_trust_modal' ||
        customId === 'menu_open_dispute_modal' ||
        customId === 'menu_open_knowledge_modal' ||
        customId === 'menu_open_event_modal' ||
        customId === 'dexp_qotd' ||
        customId === 'select_dexp_kudos_entity' ||
        customId.startsWith('att_sign:') ||
        customId.startsWith('att_disp:') ||
        customId.startsWith('open_evidence_modal:') ||
        customId === 'select_request_help' ||
        customId.startsWith('offer_req:') ||
        customId.startsWith('open_offer_modal:') ||
        customId.startsWith('btn_offer_help:') ||
        customId.startsWith('task_volunteer:') ||
        customId.startsWith('claim_task:') ||
        customId.startsWith('btn_task_claim:') ||
        customId.startsWith('rsvp_event:') ||
        customId.startsWith('vote_poll:') ||
        customId.startsWith('commit_ok:');

      if (isParticipationComponent) {
        const mamCompCheck = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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

      if (customId === 'dexp_checkin') {
        const mamRes = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          userId: linkedUser.id,
          platform: 'discord',
          externalUserId: discordUserId,
          explicitEnv: env
        });
        if (!mamRes.allowed) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE}`, flags: 64 } });
        const res = performDailyCheckIn({ communityId: community.id, userId: linkedUser.id });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDiscoverPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_checkin'
        });
      }
      if (customId === 'dexp_quest') {
        const mamRes = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          userId: linkedUser.id,
          platform: 'discord',
          externalUserId: discordUserId,
          explicitEnv: env
        });
        if (!mamRes.allowed) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE}`, flags: 64 } });
        const res = completeDailyQuest({ communityId: community.id, userId: linkedUser.id });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `🎯 ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDiscoverPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_quest'
        });
      }
      if (customId === 'dexp_qotd') {
        const state = buildCommunityExperienceState(community.id, linkedUser.id);
        if (state?.qotd.myResponse) {
          return finalizeAndRespond({
            type: 4,
            data: {
              content: isAr
                ? `✅ إجابتك المسجلة لسؤال اليوم: "${state.qotd.myResponse.answer}"`
                : `✅ Your Question of the Day answer: "${state.qotd.myResponse.answer}"`,
              flags: 64
            }
          });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_qotd_answer',
            title: isAr ? 'إجابة سؤال اليوم' : 'Question of the Day',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'answer',
                    label: shortLabel(
                      isAr
                        ? state?.qotd.prompt.promptAr || state?.qotd.prompt.prompt || 'إجابتك'
                        : state?.qotd.prompt.prompt || 'Your Answer',
                      45
                    ),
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
      if (customId === 'select_dexp_join' && selectedValue) {
        const res = joinCommunityChallenge({
          communityId: community.id,
          challengeId: selectedValue,
          userId: linkedUser.id
        });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDiscoverChallengesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'select_dexp_join'
        });
      }
      if (customId === 'dexp_kudos') {
        return finalizeAndRespond(buildDiscoverKudosPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_kudos'
        });
      }
      if (customId === 'select_dexp_kudos_entity' && selectedValue) {
        const [entityType, entityId, toUserId] = selectedValue.split(':');
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_kudos_give:${entityType}:${entityId}:${toUserId}`,
            title: isAr ? 'إرسال شكر مرتبط بالعمل' : 'Send Peer Kudos',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'category',
                    label: isAr ? 'الفئة (helpful / mentor / builder / reviewer)' : 'Category (helpful/mentor/builder/reviewer)',
                    style: 1,
                    value: 'helpful',
                    required: true
                  }
                ]
              },
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'message',
                    label: isAr ? 'رسالة الشكر' : 'Thank-You Message',
                    style: 2,
                    min_length: 4,
                    max_length: 300,
                    required: true
                  }
                ]
              }
            ]
          }
        });
      }
      if (customId === 'dexp_meet') {
        return finalizeAndRespond(buildDiscoverMeetPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_meet'
        });
      }
      if (customId === 'dexp_meet_find') {
        const res = requestOrRefreshMeetMatch({ communityId: community.id, userId: linkedUser.id });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDiscoverMeetPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'dexp_meet_find'
        });
      }
      if (customId.startsWith('dexp_meet_acc:') || customId.startsWith('dexp_meet_dec:')) {
        const isAcc = customId.startsWith('dexp_meet_acc:');
        const matchId = customId.slice(isAcc ? 'dexp_meet_acc:'.length : 'dexp_meet_dec:'.length);
        const res = respondMeetMatch({
          communityId: community.id,
          userId: linkedUser.id,
          matchId,
          decision: isAcc ? 'accept' : 'decline'
        });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDiscoverMeetPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId.split(':')[0]
        });
      }

      // Member Private Views & Helper Flows
      if (customId === 'menu_offer_help') {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond(buildOfferHelpPickerPayload(community, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_offer_help'
        });
      }

      if (customId === 'menu_mytasks' || customId === 'btn_mytasks') {
        return finalizeAndRespond(buildMyTasksPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }

      if (customId === 'menu_passport' || customId === 'btn_passport') {
        return finalizeAndRespond(buildPassportPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: customId
        });
      }

      if (customId === 'menu_mycontributions') {
        return finalizeAndRespond(buildMyContributionsPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_mycontributions'
        });
      }

      if (customId === 'menu_notifications') {
        return finalizeAndRespond(buildNotificationsPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_notifications'
        });
      }

      if (customId === 'menu_offers') {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⚠️ العروض والطلبات معطلة في إعدادات البوت.' : '⚠️ Help Requests & Offers are disabled in Discord bot settings.', flags: 64 }
          });
        }
        return finalizeAndRespond(buildOffersPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_offers'
        });
      }

      if (customId === 'menu_commitments') {
        return finalizeAndRespond(buildCommitmentsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_commitments'
        });
      }

      if (customId === 'menu_portfolio') {
        return finalizeAndRespond(buildPortfolioPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_portfolio'
        });
      }

      if (customId === 'menu_open_portfolio_modal') {
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_portfolio_add',
            title: isAr ? 'إضافة مخرج إلى Portfolio' : 'Add Outcome Portfolio Item',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: isAr ? 'عنوان المخرج' : 'Outcome Title', style: 1, min_length: 3, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'result', label: isAr ? 'النتيجة المتحققة' : 'Delivered Result', style: 2, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', label: isAr ? 'رابط الإثبات (اختياري HTTPS)' : 'Evidence URL (optional HTTPS)', style: 1, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('port_tog_pub:') || customId.startsWith('port_tog_feat:')) {
        const isPub = customId.startsWith('port_tog_pub:');
        const portfolioId = customId.slice(isPub ? 'port_tog_pub:'.length : 'port_tog_feat:'.length);
        const res = toggleBotPortfolioVisibility({ actor: linkedUser, portfolioId, field: isPub ? 'isPublic' : 'featured' });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildPortfolioPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'callback',
          actionName: customId.split(':')[0]
        });
      }

      if (customId === 'menu_trust') {
        return finalizeAndRespond(buildTrustPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_trust'
        });
      }

      if (customId === 'menu_open_trust_modal') {
        const proCheck = verifyCommunityEntitlement(community.id, 'advanced_trustgraph', undefined, { userId: linkedUser.id, platform: 'discord', externalUserId: discordUserId });
        if (!proCheck.allowed) {
          const isOwnerActor =
            community.ownerId === linkedUser.id || linkedUser.platformRole === 'platform_admin';
          const msg = isOwnerActor
            ? proCheck.reason || 'Advanced TrustGraph requires Community Pro.'
            : proCheck.memberMessage || 'This feature is not currently enabled on this community plan.';
          return finalizeAndRespond({ type: 4, data: { content: `⛔ ${msg}`, flags: 64 } });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_trust_create',
            title: isAr ? 'إنشاء شهادة ثقة متبادلة' : 'Request Mutual Attestation',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'counterparty', label: isAr ? 'اسم العضو أو معرفه (@username / ID)' : 'Counterparty (@username, name, or ID)', style: 1, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'objective', label: isAr ? 'الهدف أو المخرج المشترك' : 'Shared Deliverable / Objective', style: 1, min_length: 3, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'statement', label: isAr ? 'نص الشهادة' : 'Attestation Statement', style: 2, min_length: 4, max_length: 600, required: true }] }
            ]
          }
        });
      }

      if (customId.startsWith('att_sign:') || customId.startsWith('att_disp:')) {
        const action = customId.startsWith('att_sign:') ? 'agree' : 'dispute';
        const attestationId = customId.split(':')[1];
        const res = await confirmBotTrustAttestation({
          community,
          actor: linkedUser,
          attestationId,
          action,
          platform: 'discord',
          externalUserId: discordUserId
        });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildTrustPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'callback',
          actionName: action === 'agree' ? 'att_sign' : 'att_disp'
        });
      }

      if (customId === 'menu_disputes') {
        return finalizeAndRespond(buildDisputesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_disputes'
        });
      }

      if (customId === 'menu_open_dispute_modal') {
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_dispute_file',
            title: isAr ? 'فتح نزاع مجتمعي' : 'File Community Dispute',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'reason', label: isAr ? 'سبب وتفاصيل النزاع' : 'Dispute Reason & Context', style: 2, min_length: 4, max_length: 800, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'contribution_id', label: isAr ? 'معرف المساهمة (اختياري)' : 'Contribution ID (optional)', style: 1, required: false }] },
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', label: isAr ? 'رابط الدليل (اختياري HTTPS)' : 'Evidence Link (optional HTTPS)', style: 1, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('disp_res:') || customId.startsWith('disp_app:')) {
        const decision = customId.startsWith('disp_res:') ? 'resolved' : 'appealed';
        const disputeId = customId.split(':')[1];
        const targetDisp = (db.disputes || []).find((d) => d.id === disputeId && d.communityId === community.id);
        if (decision === 'resolved' && targetDisp?.contributionId) {
          if (!access.isReviewer && !access.isStaff) {
            return finalizeAndRespond({ type: 4, data: { content: isAr ? '⛔ صلاحية المراجع أو المشرف مطلوبة.' : '⛔ Reviewer or staff role required.', flags: 64 } });
          }
          return finalizeAndRespond({
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: isAr
                ? `⚖️ **اختر أثر حل النزاع على المساهمة المرتبطة** (\`${targetDisp.contributionId}\`):`
                : `⚖️ **Select outcome for linked contribution** (\`${targetDisp.contributionId}\`):`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: isAr ? '✅ اعتماد المساهمة' : '✅ Verify Contribution', custom_id: `disp_out:${disputeId}:verified` },
                    { type: 2, style: 4, label: isAr ? '❌ رفض المساهمة' : '❌ Reject Contribution', custom_id: `disp_out:${disputeId}:rejected` },
                    { type: 2, style: 2, label: isAr ? '⚖️ إبقاء الحالة متنازعاً عليها' : '⚖️ Keep Disputed', custom_id: `disp_out:${disputeId}:keep_disputed` }
                  ]
                }
              ],
              flags: 64
            }
          });
        }
        const res = await resolveBotDispute({
          community,
          actor: linkedUser,
          disputeId,
          decision,
          resolution: decision === 'resolved' ? `Resolved by ${linkedUser.name} via Discord` : `Appealed by ${linkedUser.name} via Discord`,
          platform: 'discord',
          externalUserId: discordUserId
        });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDisputesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'callback',
          actionName: decision === 'resolved' ? 'disp_res' : 'disp_app'
        });
      }

      if (customId.startsWith('disp_out:')) {
        const [, disputeId, outcomeRaw] = customId.split(':');
        const contributionOutcome = (outcomeRaw === 'verified' || outcomeRaw === 'rejected' ? outcomeRaw : 'keep_disputed') as
          | 'verified'
          | 'rejected'
          | 'keep_disputed';
        const res = await resolveBotDispute({
          community,
          actor: linkedUser,
          disputeId,
          decision: 'resolved',
          resolution: `Resolved by ${linkedUser.name} via Discord (${contributionOutcome})`,
          contributionOutcome,
          platform: 'discord',
          externalUserId: discordUserId
        });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(buildDisputesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'callback',
          actionName: 'disp_out'
        });
      }

      if (customId === 'menu_shield') {
        return finalizeAndRespond(buildShieldPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'menu_shield'
        });
      }

      if (customId === 'menu_open_knowledge_modal') {
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_knowledge_publish',
            title: isAr ? 'نشر مقال في قاعدة المعرفة' : 'Publish Knowledge Article',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: isAr ? 'عنوان المقال' : 'Article Title', style: 1, min_length: 3, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'content', label: isAr ? 'المحتوى والدليل' : 'Article Content', style: 2, min_length: 8, max_length: 1500, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'source_url', label: isAr ? 'رابط مصدر موثق (اختياري HTTPS)' : 'Source Card URL (optional HTTPS)', style: 1, required: false }] }
            ]
          }
        });
      }

      if (customId === 'menu_open_event_modal') {
        if (!isBotServiceEnabled(community, 'discord', 'events')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in Discord bot settings.', flags: 64 } });
        }
        if (!['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(access.role)) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⛔ صلاحية المنظم أو المشرف مطلوبة.' : '⛔ Event organizer or staff role required.', flags: 64 } });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_event_create',
            title: isAr ? 'جدولة فعالية جديدة' : 'Schedule Community Event',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: isAr ? 'عنوان الفعالية' : 'Event Title', style: 1, min_length: 3, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'date', label: isAr ? 'التاريخ (YYYY-MM-DD HH:mm)' : 'Date & Time (YYYY-MM-DD HH:mm)', style: 1, required: true, value: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16).replace('T', ' ') }] },
              { type: 1, components: [{ type: 4, custom_id: 'location', label: isAr ? 'المكان أو الرابط' : 'Location / Voice Channel', style: 1, required: true, value: 'Community Hub' }] },
              { type: 1, components: [{ type: 4, custom_id: 'description', label: isAr ? 'الوصف' : 'Description', style: 2, required: false }] }
            ]
          }
        });
      }

      if (customId === 'menu_switch_comm') {
        return finalizeAndRespond(
          buildSwitchCommunityPayload(userComms, community.id, appUrl, isAr, Boolean(guildId)),
          {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: interactionLogType,
            actionName: 'menu_switch_comm'
          }
        );
      }

      if (customId === 'select_switch_comm' && selectedValue) {
        const targetComm = userComms.find((c) => c.id === selectedValue);
        if (!targetComm) {
          return finalizeAndRespond(
            { type: 4, data: { content: isAr ? '⛔ ليس لديك وصول موثق لهذا المجتمع.' : '⛔ You do not have verified membership in that community.', flags: 64 } },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'select', actionName: 'select_switch_comm', status: 'rejected' }
          );
        }
        const targetAccess = resolveCommunityAccessForBot(db, linkedUser, targetComm, {
          autoJoinIfExternalGroup: false,
          platform: 'discord'
        });
        if (!targetAccess.ok) {
          return finalizeAndRespond(
            { type: 4, data: { content: `⛔ ${targetAccess.error}`, flags: 64 } },
            { communityId: targetComm.id, userId: linkedUser.id, discordUserId, type: 'select', actionName: 'select_switch_comm', status: 'rejected' }
          );
        }
        dbOperations.setBotConversationState({
          platform: 'discord',
          externalUserId: linkedUser.id,
          chatId: `pref_dc_${discordUserId}`,
          communityId: targetComm.id,
          flow: 'switch_comm',
          step: 'done',
          payload: { communityId: targetComm.id },
          ttlMinutes: 60 * 24 * 30
        });
        const switchedHub = buildDiscordHubMessage(targetComm, linkedUser, appUrl, isAr, userComms.length);
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              ...switchedHub,
              content: isAr
                ? `🔄 تم التبديل إلى **${targetComm.name}**`
                : `🔄 Switched active workspace to **${targetComm.name}**`,
              ...(guildId ? { flags: 64 } : {})
            }
          },
          {
            communityId: targetComm.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'select',
            actionName: `select_switch_comm:${targetComm.id}`
          }
        );
      }

      if (customId.startsWith('commit_ok:')) {
        const commitId = customId.slice('commit_ok:'.length);
        const targetCommit = db.commitments.find((c) => c.id === commitId && c.communityId === community.id);
        if (!targetCommit) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '❌ الالتزام غير موجود في هذا المجتمع.' : '❌ Commitment not found in this community.', flags: 64 }
          });
        }
        if (
          targetCommit.committedById !== linkedUser.id &&
          targetCommit.expectingDeliveryId !== linkedUser.id &&
          !access.isStaff
        ) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⛔ غير مصرح لك بتحديث هذا الالتزام.' : '⛔ Not authorized to update this commitment.', flags: 64 }
          });
        }
        dbOperations.updateCommitmentStatus(targetCommit.id, linkedUser.id, 'fulfilled', 'Confirmed via Discord');
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: isAr
                ? `✅ تم تأكيد إنجاز الالتزام: **${targetCommit.agreedWhat}**`
                : `✅ Commitment marked fulfilled: **${targetCommit.agreedWhat}**`,
              flags: 64
            }
          },
          {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'callback',
            actionName: `commit_ok:${commitId}`
          }
        );
      }

      if (customId === 'notif_read_all') {
        dbOperations.markAllNotificationsRead(linkedUser.id);
        return finalizeAndRespond(buildNotificationsPayload(community, linkedUser, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: interactionLogType,
          actionName: 'notif_read_all'
        });
      }

      if (customId === 'btn_sync_roles') {
        const syncRes = await syncDiscordMemberRoles({ community, user: linkedUser, explicitEnv: env });
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: syncRes.skippedReason
                ? `ℹ️ ${syncRes.skippedReason}`
                : syncRes.ok
                ? isAr
                  ? `✅ تمت مزامنة أدوار Discord لحسابك (أُضيف: ${syncRes.added.length} | أُزيل: ${syncRes.removed.length}).`
                  : `✅ Synced Discord roles (Added: ${syncRes.added.length} | Removed: ${syncRes.removed.length}).`
                : `⚠️ ${syncRes.errors.join('; ')}`,
              flags: 64
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: interactionLogType, actionName: 'btn_sync_roles' }
        );
      }

      if (customId === 'menu_open_poll_modal') {
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_poll_create',
            title: isAr ? 'إنشاء تصويت Poll2Plan جديد' : 'Create New Poll2Plan Decision',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'question',
                    label: isAr ? 'سؤال التصويت' : 'Poll Question',
                    style: 1,
                    min_length: 4,
                    max_length: 140,
                    required: true
                  }
                ]
              },
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'options',
                    label: isAr ? 'الخيارات (مفصولة بفاصلة أو سطر)' : 'Options (comma or newline separated)',
                    style: 2,
                    min_length: 3,
                    max_length: 400,
                    required: true
                  }
                ]
              }
            ]
          }
        });
      }

      // Modal Launch Buttons
      if (customId === 'menu_open_help_modal') {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_help_request',
            title: isAr ? 'طلب مساعدة NeedSignal جديد' : 'New NeedSignal Help Request',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: isAr ? 'عنوان الطلب' : 'Request Title', style: 1, min_length: 4, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'description', label: isAr ? 'الوصف والتفاصيل' : 'Description', style: 2, min_length: 8, max_length: 1200, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'skills', label: isAr ? 'المهارات المطلوبة (مفصولة بفاصلة)' : 'Skills Needed (comma-separated)', style: 1, required: false }] },
              { type: 1, components: [{ type: 4, custom_id: 'priority', label: isAr ? 'الأولوية (low/medium/high/urgent)' : 'Priority (low/medium/high/urgent)', style: 1, required: false, value: 'medium' }] }
            ]
          }
        });
      }

      if (customId === 'menu_open_contrib_modal') {
        if (!isBotServiceEnabled(community, 'discord', 'contributions')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المساهمات معطلة في إعدادات البوت.' : '⚠️ Contributions are disabled in Discord bot settings.', flags: 64 } });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: 'modal_contribution_custom',
            title: isAr ? 'تسجيل مساهمة مجتمعية' : 'Log Community Contribution',
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'title', label: isAr ? 'عنوان المساهمة' : 'Contribution Title', style: 1, min_length: 4, max_length: 120, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', label: isAr ? 'رابط الإثبات العام (HTTPS)' : 'Public HTTPS Evidence URL', style: 1, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'notes', label: isAr ? 'ملخص الإنجاز' : 'Summary', style: 2, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('open_evidence_modal:')) {
        if (!isBotServiceEnabled(community, 'discord', 'contributions')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المساهمات معطلة في إعدادات البوت.' : '⚠️ Contributions are disabled in Discord bot settings.', flags: 64 } });
        }
        const taskId = customId.slice('open_evidence_modal:'.length);
        const task = db.tasks.find((t) => t.id === taskId && t.communityId === community.id);
        if (!task) return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ المهمة غير موجودة.' : '❌ Task not found.', flags: 64 } });
        if (task.status === 'completed' || task.status === 'under_review') {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? `ℹ️ هذه المهمة بالفعل في حالة \`${task.status}\`.` : `ℹ️ This task is already \`${task.status}\`.`, flags: 64 } });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_evidence:${task.id}`,
            title: shortLabel(isAr ? `إثبات: ${task.title}` : `Evidence: ${task.title}`, 42),
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'evidence_url', label: isAr ? 'رابط الإثبات (HTTPS)' : 'Public HTTPS Deliverable URL', style: 1, required: true, placeholder: 'https://github.com/...' }] },
              { type: 1, components: [{ type: 4, custom_id: 'notes', label: isAr ? 'ملخص الإنجاز' : 'Deliverable Summary', style: 2, required: false }] }
            ]
          }
        });
      }

      if (customId === 'select_request_help' && selectedValue) {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        const targetReq = db.requests.find((r) => r.id === selectedValue && r.communityId === community.id);
        if (!targetReq) return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ الطلب غير موجود.' : '❌ Request not found.', flags: 64 } });
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_offer:${targetReq.id}`,
            title: shortLabel(isAr ? `عرض مساعدة: ${targetReq.title}` : `Offer Help: ${targetReq.title}`, 42),
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'proposal', label: isAr ? 'كيف يمكنك المساعدة؟' : 'How can you help?', style: 2, min_length: 6, max_length: 1000, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'skills', label: isAr ? 'المهارات ذات الصلة (مفصولة بفاصلة)' : 'Relevant Skills (comma-separated)', style: 1, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('open_offer_modal:')) {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        const reqId = customId.slice('open_offer_modal:'.length);
        const targetReq = db.requests.find((r) => r.id === reqId && r.communityId === community.id);
        if (!targetReq) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ الطلب غير موجود.' : '❌ Request not found.', flags: 64 } });
        }
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_offer:${targetReq.id}`,
            title: shortLabel(isAr ? `عرض مساعدة: ${targetReq.title}` : `Offer Help: ${targetReq.title}`, 42),
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'proposal', label: isAr ? 'كيف يمكنك المساعدة؟' : 'How can you help?', style: 2, min_length: 6, max_length: 1000, required: true }] },
              { type: 1, components: [{ type: 4, custom_id: 'skills', label: isAr ? 'المهارات ذات الصلة (مفصولة بفاصلة)' : 'Relevant Skills (comma-separated)', style: 1, required: false }] }
            ]
          }
        });
      }

      if (customId.startsWith('offer_req:') || customId.startsWith('btn_offer_help:')) {
        if (!isBotServiceEnabled(community, 'discord', 'helpRequests')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in Discord bot settings.', flags: 64 } });
        }
        const reqId = customId.split(':')[1];
        const res = await submitBotOfferForRequest({
          community,
          actor: linkedUser,
          requestId: reqId,
          proposal: isAr ? `قدّم ${linkedUser.name} عرض مساعدة عبر Discord.` : `${linkedUser.name} offered to assist via Discord.`,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
              content: isAr
                ? `✅ **تم إرسال عرض المساعدة** من **${linkedUser.name}** على **${res.request.title}**.`
                : `✅ **Offer Submitted** by **${linkedUser.name}** on **${res.request.title}**.`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: isAr ? '✅ قبول العرض (المالك)' : '✅ Accept Offer (Owner)', custom_id: `offer_acc:${res.offer.id}` },
                    { type: 2, style: 4, label: isAr ? '❌ رفض' : '❌ Decline', custom_id: `offer_dec:${res.offer.id}` }
                  ]
                }
              ],
              flags: 64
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
          { type: 4, data: { content: `✅ **${res.message}**`, flags: 64 } },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: customId.split(':')[0] }
        );
      }

      if (customId.startsWith('task_volunteer:') || customId.startsWith('claim_task:') || customId.startsWith('btn_task_claim:')) {
        if (!isBotServiceEnabled(community, 'discord', 'tasks')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ المهام معطلة في إعدادات البوت.' : '⚠️ Tasks are disabled in Discord bot settings.', flags: 64 } });
        }
        const tid = customId.split(':')[1];
        const isClaim = customId.startsWith('claim_task:') || customId.startsWith('btn_task_claim:');
        const res = isClaim
          ? await claimBotTask({ community, actor: linkedUser, taskId: tid, scopeKey: guildId ? `discord:${guildId}` : undefined, explicitEnv: env })
          : await volunteerBotTask({ community, actor: linkedUser, taskId: tid, scopeKey: guildId ? `discord:${guildId}` : undefined, explicitEnv: env });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: isAr
                ? `🙋 **${linkedUser.name}** يعمل الآن على المهمة **${res.task.title}** (\`${res.task.status}\`).`
                : `🙋 **${linkedUser.name}** is now active on task **${res.task.title}** (\`${res.task.status}\`).`,
              components: [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: isAr ? '📤 إرسال إثبات' : '📤 Submit Evidence', custom_id: `open_evidence_modal:${res.task.id}` },
                    { type: 2, style: 2, label: isAr ? '📊 عرض الحالة' : '📊 View Status', custom_id: `task_status:${res.task.id}` }
                  ]
                }
              ],
              flags: 64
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
            reason: isAr ? `تمت المراجعة والمصادقة بواسطة ${linkedUser.name} عبر Discord` : `Verified by ${linkedUser.name} via Discord`,
            explicitEnv: env
          });
          if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
          return finalizeAndRespond(
            {
              type: 4,
              data: {
                content: isAr
                  ? `✅ تم توثيق المساهمة **${res.contribution.title}** بواسطة **${linkedUser.name}**!`
                  : `✅ Contribution **${res.contribution.title}** verified by **${linkedUser.name}**!`
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'review_verify' }
          );
        }

        if (!access.isReviewer) {
          return finalizeAndRespond({
            type: 4,
            data: { content: isAr ? '⛔ صلاحية المراجع أو المالك مطلوبة.' : '⛔ Reviewer or owner permission required.', flags: 64 }
          });
        }

        const decision = actionType === 'reject' ? 'rejected' : 'revision_requested';
        return finalizeAndRespond({
          type: 9,
          data: {
            custom_id: `modal_review:${decision}:${contribId}`,
            title: decision === 'rejected'
              ? isAr ? 'رفض المساهمة' : 'Reject Contribution'
              : isAr ? 'طلب تعديل / توضيح' : 'Request Revision / Info',
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 4,
                    custom_id: 'reason',
                    label: decision === 'rejected'
                      ? isAr ? 'سبب الرفض' : 'Rejection Reason'
                      : isAr ? 'ما التعديلات المطلوبة؟' : 'What updates are needed?',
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
        if (!isBotServiceEnabled(community, 'discord', 'events')) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in Discord bot settings.', flags: 64 } });
        }
        const eventId = customId.slice('rsvp_event:'.length);
        const res = await toggleBotEventRsvp({
          community,
          actor: linkedUser,
          eventId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: res.attending
                ? isAr
                  ? `✅ تم تأكيد تسجيلك في **${res.event.title}** (${res.event.rsvps.length} مشارك).`
                  : `✅ RSVP confirmed for **${res.event.title}** (${res.event.rsvps.length} going).`
                : isAr
                ? `ℹ️ تم إلغاء تسجيلك في **${res.event.title}**.`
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
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ التصويت غير موجود.' : '❌ Poll not found in this community.', flags: 64 } });
        }
        const updatedPoll = dbOperations.castVote(pollId, altId, linkedUser.id);
        if (!updatedPoll) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⚠️ هذا التصويت مغلق.' : '⚠️ This poll is closed.', flags: 64 } });
        }
        const chosenAlt = updatedPoll.alternatives.find((a) => a.id === altId);
        const tallyText = updatedPoll.alternatives
          .map((a) => `• **${a.text}**: ${(a.votes || []).length} ${isAr ? 'صوت' : 'vote(s)'}${a.id === altId ? ' ✅' : ''}`)
          .join('\n');
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              embeds: [
                {
                  title: isAr ? `🗳️ تم تسجيل صوتك — ${updatedPoll.question}` : `🗳️ Vote Recorded — ${updatedPoll.question}`,
                  description: isAr
                    ? `اخترت **${chosenAlt?.text || altId}**.\n\n${tallyText}`
                    : `You voted for **${chosenAlt?.text || altId}**.\n\n${tallyText}`,
                  color: 0x8b5cf6
                }
              ],
              flags: 64
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'vote_poll' }
        );
      }

      if (customId.startsWith('poll_close:')) {
        const pollId = customId.slice('poll_close:'.length);
        const pollTarget = db.polls.find((p) => p.id === pollId && p.communityId === community.id);
        if (!pollTarget) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ التصويت غير موجود.' : '❌ Poll not found.', flags: 64 } });
        }
        if (!access.isStaff && pollTarget.creatorId !== linkedUser.id) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⛔ صلاحية المشرف مطلوبة لإغلاق التصويت.' : '⛔ Staff or poll creator permission required.', flags: 64 } });
        }
        const closed = dbOperations.closePoll(pollId, linkedUser.id);
        const winner = closed?.alternatives.find((a) => a.id === closed.winningAlternativeId);
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              embeds: [
                {
                  title: isAr ? `🔒 تم إغلاق التصويت — ${pollTarget.question}` : `🔒 Poll Closed — ${pollTarget.question}`,
                  description: winner
                    ? isAr
                      ? `🏆 الخيار الفائز: **${winner.text}** (${(winner.votes || []).length} صوت)`
                      : `🏆 Winning Choice: **${winner.text}** (${(winner.votes || []).length} votes)`
                    : isAr
                    ? 'تم إغلاق التصويت.'
                    : 'Poll closed.',
                  color: 0x64748b
                }
              ],
              components: access.isStaff
                ? [
                    {
                      type: 1,
                      components: [
                        {
                          type: 2,
                          style: 3,
                          label: isAr ? '📋 تحويل إلى خطة تنفيذ' : '📋 Convert to Execution Plan',
                          custom_id: `poll_plan:${pollId}`
                        }
                      ]
                    }
                  ]
                : []
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'poll_close' }
        );
      }

      if (customId.startsWith('poll_plan:')) {
        const pollId = customId.slice('poll_plan:'.length);
        const pollTarget = db.polls.find((p) => p.id === pollId && p.communityId === community.id);
        if (!pollTarget) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ التصويت غير موجود.' : '❌ Poll not found.', flags: 64 } });
        }
        if (!access.isStaff) {
          return finalizeAndRespond({ type: 4, data: { content: isAr ? '⛔ صلاحية المشرف مطلوبة.' : '⛔ Staff permission required.', flags: 64 } });
        }
        const conv = dbOperations.convertPollToPlan(
          pollId,
          linkedUser.id,
          `Plan: ${pollTarget.question}`,
          'Converted from Discord Poll2Plan decision'
        );
        return finalizeAndRespond(
          {
            type: 4,
            data: {
              content: conv
                ? isAr
                  ? `📋 تم تحويل التصويت إلى خطة تنفيذ (**${conv.plan.title}**) وإضافة ${(conv.tasks || []).length} مهام!`
                  : `📋 Converted poll to Execution Plan **${conv.plan.title}** with ${(conv.tasks || []).length} QuestLoop task(s)!`
                : isAr
                ? '⚠️ تعذر تحويل التصويت.'
                : '⚠️ Unable to convert poll to plan.'
            }
          },
          { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'callback', actionName: 'poll_plan' }
        );
      }

      return finalizeAndRespond({ type: 4, data: { content: `❌ Unrecognized action: \`${customId}\``, flags: 64 } });
    }

    // 4. MODAL_SUBMIT (type === 5)
    if (interaction.type === InteractionType.MODAL_SUBMIT) {
      const modalId = String(interaction.data?.custom_id || '');
      if (!linkedUser || !community) {
        return finalizeAndRespond(buildUnlinkedProfileResponse(appUrl, undefined, isAr), {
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
        modalId.startsWith('modal_offer:') ||
        modalId === 'modal_portfolio_add' ||
        modalId === 'modal_trust_create' ||
        modalId === 'modal_dispute_file' ||
        modalId === 'modal_knowledge_publish' ||
        modalId === 'modal_event_create' ||
        modalId === 'modal_expert_publish' ||
        modalId === 'modal_qotd_answer' ||
        modalId.startsWith('modal_kudos_give:') ||
        modalId.startsWith('modal_expert_book:');

      if (isParticipationModal) {
        const mamModalCheck = await trackMonthlyActiveMemberForCommunity({
          communityId: community.id,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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
          scopeKey: guildId ? `discord:${guildId}` : undefined,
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

      if (modalId === 'modal_poll_create') {
        const question = extractModalField(interaction, 'question');
        const optsRaw = extractModalField(interaction, 'options');
        const opts = optsRaw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
        if (question.length < 4 || opts.length < 2) {
          return finalizeAndRespond(
            {
              type: 4,
              data: {
                content: isAr
                  ? '⚠️ يرجى كتابة سؤال واضح وخيارين على الأقل.'
                  : '⚠️ Please enter a clear question and at least 2 options.',
                flags: 64
              }
            },
            { communityId: community.id, userId: linkedUser.id, discordUserId, type: 'modal', actionName: 'modal_poll_create', status: 'rejected' }
          );
        }
        dbOperations.createPoll({
          communityId: community.id,
          creatorId: linkedUser.id,
          question,
          alternatives: opts.map((t) => ({ text: t }))
        });
        return finalizeAndRespond(buildPollsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_poll_create'
        });
      }

      if (modalId === 'modal_portfolio_add') {
        const res = await createBotPortfolioItem({
          community,
          actor: linkedUser,
          title: extractModalField(interaction, 'title'),
          deliveredResult: extractModalField(interaction, 'result'),
          evidenceUrl: extractModalField(interaction, 'evidence_url') || undefined,
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildPortfolioPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_portfolio_add'
        });
      }

      if (modalId === 'modal_trust_create') {
        const res = await createBotTrustAttestation({
          community,
          actor: linkedUser,
          counterpartyIdentifier: extractModalField(interaction, 'counterparty'),
          objective: extractModalField(interaction, 'objective'),
          statement: extractModalField(interaction, 'statement'),
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildTrustPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_trust_create'
        });
      }

      if (modalId === 'modal_dispute_file') {
        const res = await fileBotDispute({
          community,
          actor: linkedUser,
          reason: extractModalField(interaction, 'reason'),
          contributionId: extractModalField(interaction, 'contribution_id') || undefined,
          evidenceUrl: extractModalField(interaction, 'evidence_url') || undefined,
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildDisputesPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_dispute_file'
        });
      }

      if (modalId === 'modal_knowledge_publish') {
        const res = await publishBotKnowledgeArticle({
          community,
          actor: linkedUser,
          title: extractModalField(interaction, 'title'),
          content: extractModalField(interaction, 'content'),
          sourceUrl: extractModalField(interaction, 'source_url') || undefined,
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildKnowledgePayload(community, appUrl, undefined, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_knowledge_publish'
        });
      }

      if (modalId === 'modal_event_create') {
        const res = await createBotEvent({
          community,
          actor: linkedUser,
          title: extractModalField(interaction, 'title'),
          date: extractModalField(interaction, 'date'),
          location: extractModalField(interaction, 'location') || 'Community Hub',
          description: extractModalField(interaction, 'description') || undefined,
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⛔ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildEventsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_event_create'
        });
      }

      if (modalId === 'modal_expert_publish') {
        const skillsRaw = extractModalField(interaction, 'skills');
        const slotsRaw = extractModalField(interaction, 'slots');
        const hoursRaw = Number(extractModalField(interaction, 'hours') || '3');
        const bio = extractModalField(interaction, 'bio');
        const declaredSkills = skillsRaw.split(',').map((s) => s.trim()).filter(Boolean);
        const availableSlots = slotsRaw.split(',').map((s) => s.trim()).filter(Boolean);
        const res = await upsertBotExpertProfile({
          community,
          actor: linkedUser,
          declaredSkills,
          experienceBio: bio,
          availableSlots,
          availableHoursPerWeek: Number.isFinite(hoursRaw) && hoursRaw > 0 ? hoursRaw : 3,
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildExpertsPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_expert_publish'
        });
      }

      if (modalId.startsWith('modal_expert_book:')) {
        const profileId = modalId.slice('modal_expert_book:'.length);
        const res = await bookBotExpertAppointment({
          community,
          actor: linkedUser,
          expertProfileIdOrMember: profileId,
          requestedSlot: extractModalField(interaction, 'slot'),
          topic: extractModalField(interaction, 'topic'),
          platform: 'discord',
          externalUserId: discordUserId,
          scopeKey: guildId ? `discord:${guildId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: isAr
                ? `✅ تم حجز جلسة 1:1 مع **${res.expertName}**\n• الموعد: **${res.appointment.requestedSlot}**\n• الموضوع: *${res.appointment.topic}*`
                : `✅ Confirmed 1:1 Office Hours with **${res.expertName}**\n• Slot: **${res.appointment.requestedSlot}**\n• Topic: *${res.appointment.topic}*`,
              flags: 64
            }
          },
          {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'modal',
            actionName: 'modal_expert_book'
          }
        );
      }

      if (modalId === 'modal_qotd_answer') {
        const res = submitQotdAnswer({
          communityId: community.id,
          userId: linkedUser.id,
          answer: extractModalField(interaction, 'answer')
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(buildDiscoverPayload(community, linkedUser, appUrl, isAr), {
          communityId: community.id,
          userId: linkedUser.id,
          discordUserId,
          type: 'modal',
          actionName: 'modal_qotd_answer'
        });
      }

      if (modalId.startsWith('modal_kudos_give:')) {
        const [, entityType, entityId, toUserId] = modalId.split(':');
        const rawCat = extractModalField(interaction, 'category').toLowerCase();
        const category = (['helpful', 'mentor', 'builder', 'reviewer'].includes(rawCat) ? rawCat : 'helpful') as KudosCategory;
        const res = giveMemberKudos({
          communityId: community.id,
          fromUserId: linkedUser.id,
          toUserId: toUserId || '',
          linkedEntityType: (entityType || 'contribution') as KudosLinkedEntityType,
          linkedEntityId: entityId || '',
          category,
          message: extractModalField(interaction, 'message')
        });
        if (!res.ok) {
          return finalizeAndRespond({ type: 4, data: { content: `⚠️ ${res.error}`, flags: 64 } });
        }
        return finalizeAndRespond(
          {
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: isAr
                ? `🙏 تم إرسال شكر (**${res.kudos.category}**) مرتبط بالعمل بنجاح!`
                : `🙏 Peer Kudos (**${res.kudos.category}**) sent and linked to verified work!`,
              flags: 64
            }
          },
          {
            communityId: community.id,
            userId: linkedUser.id,
            discordUserId,
            type: 'modal',
            actionName: 'modal_kudos_give'
          }
        );
      }

      return finalizeAndRespond({ type: 4, data: { content: isAr ? '❌ نوع النافذة غير مدعوم.' : '❌ Unsupported modal submission.', flags: 64 } });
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
    appIdConfigured: Boolean((env.DISCORD_APPLICATION_ID || '').trim()),
    publicKeyConfigured: Boolean(env.DISCORD_PUBLIC_KEY || process.env.DISCORD_PUBLIC_KEY)
  });
}
