// Community OS — Telegram Mini App (WebApp) InitData Cryptographic Auth & Group Membership Bridge
import { NextRequest, NextResponse } from 'next/server';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { setSessionCookie } from '@/lib/services/auth';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';
import { trackMonthlyActiveMemberForCommunity } from '@/lib/services/subscriptionService';
import { dbOperations, ensureDatabaseHydrated, getDatabase, isMembershipActive, persistDatabaseNow } from '@/lib/db/store';
import { findCommunityForExternalChat } from '@/lib/services/botDomainService';

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function decodeMiniAppStartParam(rawParam?: string): { communityId?: string; groupId?: string } {
  const clean = String(rawParam || '').trim();
  if (!clean || clean === 'hub') return {};
  const tgDual = clean.match(/^tg_(n?\d+)__([A-Za-z0-9_-]+)$/);
  if (tgDual) {
    const rawChat = tgDual[1];
    const groupId = rawChat.startsWith('n') ? `-${rawChat.slice(1)}` : rawChat;
    return { groupId, communityId: tgDual[2] };
  }
  if (clean.startsWith('comm_')) {
    const rest = clean.slice('comm_'.length).trim();
    if (rest.startsWith('comm_')) {
      // Double-prefixed safety fallback
      return { communityId: rest };
    }
    // Check if the underlying community id literally begins with "comm_" (common in Community OS!)
    const db = getDatabase();
    if (db.communities.some((c) => c.id === clean)) {
      return { communityId: clean };
    }
    return { communityId: rest || clean };
  }
  const groupOnly = clean.match(/^g_(n?\d+)$/);
  if (groupOnly) {
    const rawChat = groupOnly[1];
    return { groupId: rawChat.startsWith('n') ? `-${rawChat.slice(1)}` : rawChat };
  }
  return { communityId: clean };
}

async function verifyTelegramMiniAppInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86400
): Promise<
  | {
      ok: true;
      user: {
        id: string;
        username?: string;
        firstName?: string;
        lastName?: string;
        languageCode?: string;
        photoUrl?: string;
      };
      authDate: number;
      startParam?: string;
      chat?: {
        id: string;
        type?: string;
        title?: string;
      };
      chatType?: string;
    }
  | { ok: false; error: string; status: number }
> {
  const cleanData = String(initData || '').trim();
  const cleanToken = String(botToken || '').trim();
  if (!cleanData) {
    return { ok: false, error: 'Missing Telegram Mini App initData payload.', status: 400 };
  }
  if (!cleanToken) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured on the server.', status: 503 };
  }

  const params = new URLSearchParams(cleanData);
  const providedHash = (params.get('hash') || '').trim().toLowerCase();
  if (!providedHash || !/^[0-9a-f]{64}$/.test(providedHash)) {
    return { ok: false, error: 'Malformed or missing initData HMAC hash.', status: 401 };
  }

  const authDateRaw = params.get('auth_date');
  const authDate = Number(authDateRaw);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, error: 'Invalid initData auth_date timestamp.', status: 401 };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - authDate > maxAgeSeconds) {
    return {
      ok: false,
      error: 'Telegram Mini App session expired. Close and reopen the Mini App from Telegram.',
      status: 401
    };
  }
  if (authDate - nowSec > 300) {
    return { ok: false, error: 'Invalid future initData auth_date timestamp.', status: 401 };
  }

  const entries: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      entries.push(`${key}=${value}`);
    }
  });
  entries.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = entries.join('\n');

  const enc = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretKeyBytes = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(cleanToken));
  const secretKey = await crypto.subtle.importKey(
    'raw',
    secretKeyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const calculatedHash = toHex(await crypto.subtle.sign('HMAC', secretKey, enc.encode(dataCheckString)));

  if (!constantTimeEqualHex(calculatedHash, providedHash)) {
    return { ok: false, error: 'Invalid Telegram Mini App cryptographic signature.', status: 401 };
  }

  const rawUser = params.get('user');
  if (!rawUser) {
    return { ok: false, error: 'Missing verified Telegram user object inside initData.', status: 400 };
  }

  let parsedUser: any;
  try {
    parsedUser = JSON.parse(rawUser);
  } catch {
    return { ok: false, error: 'Malformed Telegram user JSON in initData.', status: 400 };
  }

  const tgId = String(parsedUser?.id || '').trim();
  if (!/^\d+$/.test(tgId)) {
    return { ok: false, error: 'Missing numeric Telegram user ID in initData.', status: 400 };
  }

  let signedChat: { id: string; type?: string; title?: string } | undefined;
  const rawChat = params.get('chat');
  if (rawChat) {
    try {
      const parsedChat = JSON.parse(rawChat);
      const cId = String(parsedChat?.id || '').trim();
      if (/^-?\d+$/.test(cId)) {
        signedChat = {
          id: cId,
          type: parsedChat?.type ? String(parsedChat.type) : undefined,
          title: parsedChat?.title ? String(parsedChat.title) : undefined
        };
      }
    } catch {
      signedChat = undefined;
    }
  }

  return {
    ok: true,
    authDate,
    startParam: params.get('start_param') || undefined,
    chat: signedChat,
    chatType: params.get('chat_type') || signedChat?.type || undefined,
    user: {
      id: tgId,
      username: parsedUser?.username ? String(parsedUser.username) : undefined,
      firstName: parsedUser?.first_name ? String(parsedUser.first_name) : undefined,
      lastName: parsedUser?.last_name ? String(parsedUser.last_name) : undefined,
      languageCode: parsedUser?.language_code ? String(parsedUser.language_code) : undefined,
      photoUrl: parsedUser?.photo_url ? String(parsedUser.photo_url) : undefined
    }
  };
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_miniapp:${clientIp}`, limit: 40, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many Mini App authentication requests.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = await safeParseJsonBody<{
    initData?: string;
    communityId?: string;
    startParam?: string;
    inviteCode?: string;
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const initData = String(parsed.data?.initData || '').trim();
  const verification = await verifyTelegramMiniAppInitData(initData, env.TELEGRAM_BOT_TOKEN || '');
  if (!verification.ok) {
    return NextResponse.json(
      { success: false, error: verification.error },
      { status: verification.status }
    );
  }

  const displayName =
    [verification.user.firstName, verification.user.lastName].filter(Boolean).join(' ').trim() ||
    verification.user.username ||
    `tg_${verification.user.id}`;

  await ensureDatabaseHydrated(env, { scope: 'auth' });
  const outcome = await completeVerifiedTelegramAuth(
    req,
    env,
    {
      telegramId: verification.user.id,
      username: verification.user.username,
      displayName,
      photoUrl: verification.user.photoUrl
    },
    {
      intent: 'member',
      inviteCode: parsed.data?.inviteCode
    }
  );

  if (!outcome.ok) {
    return NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status });
  }

  const db = getDatabase();
  const decodedStart = decodeMiniAppStartParam(verification.startParam || parsed.data?.startParam);
  const signedChatId = verification.chat?.id || '';
  const requestedCidCandidate = String(parsed.data?.communityId || decodedStart.communityId || '').trim();

  let targetCommunity =
    (requestedCidCandidate ? db.communities.find((c) => c.id === requestedCidCandidate) : undefined) ||
    (signedChatId ? findCommunityForExternalChat(db, 'telegram', signedChatId) : undefined) ||
    (decodedStart.groupId ? findCommunityForExternalChat(db, 'telegram', decodedStart.groupId) : undefined) ||
    null;
  let autoDiscoveredGroupId = '';

  if (!targetCommunity && !requestedCidCandidate && !signedChatId && !decodedStart.groupId) {
    const hasExistingMembership = db.memberships.some(
      (m) => m.userId === outcome.user.id && isMembershipActive(m)
    );
    const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!hasExistingMembership && botToken) {
      const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
      const candidates: Array<{ comm: (typeof db.communities)[number]; groupId: string }> = [];
      const seenGroups = new Set<string>();
      for (const c of db.communities || []) {
        const gid = c.telegramConfig?.connected ? String(c.telegramConfig.groupId || '').trim() : '';
        if (gid && /^-?\d+$/.test(gid) && !seenGroups.has(gid)) {
          seenGroups.add(gid);
          candidates.push({ comm: c, groupId: gid });
        }
        for (const g of c.connectedTelegramGroups || []) {
          const ggid = String(g.groupId || '').trim();
          if (ggid && /^-?\d+$/.test(ggid) && !seenGroups.has(ggid)) {
            seenGroups.add(ggid);
            candidates.push({ comm: c, groupId: ggid });
          }
        }
        if (candidates.length >= 5) break;
      }
      for (const cand of candidates.slice(0, 5)) {
        try {
          const probeRes = await fetch(
            `${tgBase}/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(cand.groupId)}&user_id=${encodeURIComponent(verification.user.id)}`,
            { signal: AbortSignal.timeout(2500) }
          );
          const probeJson = (await probeRes.json().catch(() => null)) as any;
          const memberStatus = String(probeJson?.result?.status || '');
          const isMember =
            probeRes.ok &&
            probeJson?.ok &&
            ['creator', 'administrator', 'member', 'restricted'].includes(memberStatus) &&
            probeJson?.result?.is_member !== false;
          if (isMember) {
            targetCommunity = cand.comm;
            autoDiscoveredGroupId = cand.groupId;
            break;
          }
        } catch {
          // Non-fatal: continue probing remaining groups
        }
      }
    }
  }

  const launchedGroupChatId =
    signedChatId ||
    decodedStart.groupId ||
    autoDiscoveredGroupId ||
    (targetCommunity?.telegramConfig?.connected ? targetCommunity.telegramConfig.groupId : '') ||
    '';
  const launchedFromGroup = Boolean(
    signedChatId ||
      decodedStart.groupId ||
      verification.chatType === 'group' ||
      verification.chatType === 'supergroup'
  );

  let mamAlreadyCheckedForResolved = false;
  // If opened from or bound to a Telegram group and user isn't yet an active verified member, verify live via getChatMember
  if (targetCommunity) {
    const existingMem = db.memberships.find(
      (m) => m.communityId === targetCommunity.id && m.userId === outcome.user.id
    );
    const isOwnerOrAdmin =
      targetCommunity.ownerId === outcome.user.id || outcome.user.platformRole === 'platform_admin';

    if (
      existingMem &&
      (existingMem.moderationStatus === 'suspended' ||
        existingMem.status === 'suspended' ||
        existingMem.status === 'removed')
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'Your membership in this community is suspended or removed.'
        },
        { status: 403 }
      );
    }

    const alreadyActive = isOwnerOrAdmin || Boolean(existingMem && isMembershipActive(existingMem));
    const linkedGroupId = String(launchedGroupChatId || targetCommunity.telegramConfig?.groupId || '').trim();

    if (!alreadyActive && linkedGroupId && /^-?\d+$/.test(linkedGroupId)) {
      const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
      const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
      try {
        const probeRes = await fetch(
          `${tgBase}/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(linkedGroupId)}&user_id=${encodeURIComponent(verification.user.id)}`,
          { signal: AbortSignal.timeout(3500) }
        );
        const probeJson = (await probeRes.json().catch(() => null)) as any;
        const memberStatus = String(probeJson?.result?.status || '');
        const isActiveGroupMember =
          probeRes.ok &&
          probeJson?.ok &&
          ['creator', 'administrator', 'member', 'restricted'].includes(memberStatus) &&
          probeJson?.result?.is_member !== false;

        if (!isActiveGroupMember) {
          if (memberStatus === 'left' || memberStatus === 'kicked') {
            dbOperations.revokeExternalMembershipByChatUser(
              'telegram',
              linkedGroupId,
              verification.user.id,
              memberStatus === 'kicked' ? 'removed' : 'left',
              memberStatus === 'kicked' ? 'Removed from Telegram group' : 'Not an active member of Telegram group'
            );
            const revokePersistRes = await persistDatabaseNow(env, { scope: 'auth' });
            if (!revokePersistRes.ok) {
              return NextResponse.json(
                { success: false, error: revokePersistRes.error || 'Failed to persist membership revocation.' },
                { status: 503 }
              );
            }
          }
          return NextResponse.json(
            {
              success: false,
              error: `Live Telegram check confirms you are not currently a member of "${targetCommunity.telegramConfig?.groupTitle || targetCommunity.name}". Join the group first and reopen the Mini App.`
            },
            { status: 403 }
          );
        }

        const mamCheck = await trackMonthlyActiveMemberForCommunity({
          communityId: targetCommunity.id,
          scopeKey: `telegram:${linkedGroupId}`,
          userId: outcome.user.id,
          platform: 'telegram',
          externalUserId: verification.user.id,
          explicitEnv: env
        });
        if (!mamCheck.allowed) {
          return NextResponse.json(
            {
              success: false,
              error: mamCheck.memberMessage || 'Community active member limit reached.'
            },
            { status: 403 }
          );
        }
        mamAlreadyCheckedForResolved = true;

        dbOperations.upsertVerifiedGroupMembership({
          userId: outcome.user.id,
          communityId: targetCommunity.id,
          platform: 'telegram',
          externalChatId: linkedGroupId,
          externalUserId: verification.user.id,
          status: 'verified',
          verificationMethod: 'telegram_group_check'
        });
      } catch {
        return NextResponse.json(
          {
            success: false,
            error: 'Could not verify live Telegram group membership right now. Please try again.'
          },
          { status: 403 }
        );
      }
    }
  }

  const freshDiscovery = dbOperations.getMemberDiscoveryContext(outcome.user.id);
  const authorizedTargetId =
    targetCommunity &&
    (targetCommunity.ownerId === outcome.user.id ||
      outcome.user.platformRole === 'platform_admin' ||
      freshDiscovery.verifiedCommunities.some((v) => v.community.id === targetCommunity.id))
      ? targetCommunity.id
      : '';

  const needsCommunityChoice = !authorizedTargetId && freshDiscovery.verifiedCommunities.length > 1;
  const resolvedCommunityId =
    authorizedTargetId ||
    (freshDiscovery.verifiedCommunities.length === 1
      ? freshDiscovery.verifiedCommunities[0].community.id
      : '');

  if (resolvedCommunityId) {
    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: outcome.user.id,
      chatId: `pref_miniapp_${outcome.user.id}`,
      communityId: resolvedCommunityId,
      flow: 'active_community',
      step: 'selected',
      payload: {
        communityId: resolvedCommunityId,
        groupChatId: launchedGroupChatId || undefined,
        launchedFromGroup
      },
      ttlMinutes: 60 * 24 * 30
    });

    if (!mamAlreadyCheckedForResolved || resolvedCommunityId !== targetCommunity?.id) {
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: resolvedCommunityId,
        scopeKey: launchedGroupChatId ? `telegram:${launchedGroupChatId}` : undefined,
        userId: outcome.user.id,
        platform: 'telegram',
        externalUserId: verification.user.id,
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        return NextResponse.json(
          {
            success: false,
            error: mamRes.memberMessage || 'Community active member limit reached.'
          },
          { status: 403 }
        );
      }
    }
  }

  const persistAuthRes = await persistDatabaseNow(env, { scope: 'auth' });
  if (!persistAuthRes.ok) {
    return NextResponse.json(
      { success: false, error: persistAuthRes.error || 'Failed to persist authenticated session.' },
      { status: 503 }
    );
  }

  const res = NextResponse.json({
    success: true,
    authMethod: 'telegram_miniapp_initdata',
    user: outcome.user,
    languageCode: verification.user.languageCode || 'en',
    communityId: resolvedCommunityId,
    needsCommunityChoice,
    groupChatId: launchedGroupChatId || null,
    groupTitle: verification.chat?.title || targetCommunity?.telegramConfig?.groupTitle || null,
    launchedFromGroup,
    chatType: verification.chatType || (launchedFromGroup ? 'supergroup' : 'private'),
    discovery: freshDiscovery
  });
  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}
