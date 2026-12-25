'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import Link from 'next/link';
import { COMPANY_SUPPORT_EMAIL, buildSupportMailto } from '@/lib/constants/legal';
import { formatSocialHandle } from '@/lib/utils/identityDisplay';
import { MiniAppOpenRoomsTab } from '@/components/MiniAppOpenRoomsTab';
import {
  Award,
  Bell,
  Bookmark,
  Bot,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileCheck2,
  Globe,
  HandHelping,
  Handshake,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  User as UserIcon,
  Vote,
  X
} from 'lucide-react';
import {
  Commitment,
  Community,
  CommunityEvent,
  CommunityExperienceState,
  CommunityMembership,
  Contribution,
  Language,
  NeedSignalRequest,
  NotificationItem,
  Offer,
  OutcomePortfolioItem,
  PersonalGoal,
  PlanTask,
  Poll,
  SavedItem,
  User
} from '@/lib/types';

interface TelegramWebAppInstance {
  initData?: string;
  initDataUnsafe?: {
    user?: {
      id?: number;
      first_name?: string;
      username?: string;
      language_code?: string;
    };
    start_param?: string;
    chat_type?: string;
    chat?: {
      id?: number;
      type?: string;
      title?: string;
    };
  };
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  openLink?: (url: string) => void;
  openTelegramLink?: (url: string) => void;
  /** Official Telegram Bot API 9.6 Mini App method (invokes savePreparedKeyboardButton request_chat sheet). */
  requestChat?: (id: string, callback?: (confirmed: boolean) => void) => void;
}

interface AgentButton {
  text: string;
  callbackData?: string;
  url?: string;
}

interface AgentMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  isHtml?: boolean;
  messageId?: number;
  buttons?: AgentButton[][];
  timestamp: string;
}

type MiniTab = 'agent' | 'rooms' | 'requests' | 'tasks' | 'contributions' | 'polls' | 'events' | 'play' | 'me' | 'owner' | 'inbox';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rarr;/g, '→')
    .replace(/&larr;/g, '←');
}

function isSafeExternalHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
  } catch {
    return false;
  }
}

/**
 * Safe deterministic parser for Telegram HTML subset (<b>, <strong>, <i>, <em>, <code>, <u>, <s>, <a href>, <br>)
 * without dangerouslySetInnerHTML.
 */
function renderTelegramHtmlNodes(html: string, keyPrefix = 'tg'): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const normalized = String(html || '').replace(/<br\s*\/?>/gi, '\n');
  const tokenRegex = /<(b|strong|i|em|code|pre|u|s|a)(\s+[^>]*)?>([\s\S]*?)<\/\1>/i;

  let remaining = normalized;
  let idx = 0;

  while (remaining.length > 0) {
    const match = tokenRegex.exec(remaining);
    if (!match) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-txt-${idx++}`}>{decodeHtmlEntities(remaining)}</React.Fragment>
      );
      break;
    }

    if (match.index > 0) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-txt-${idx++}`}>
          {decodeHtmlEntities(remaining.slice(0, match.index))}
        </React.Fragment>
      );
    }

    const tag = match[1].toLowerCase();
    const attrs = match[2] || '';
    const inner = match[3] || '';
    const childNodes = renderTelegramHtmlNodes(inner, `${keyPrefix}-${idx}`);

    if (tag === 'b' || tag === 'strong') {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-white">
          {childNodes}
        </strong>
      );
    } else if (tag === 'i' || tag === 'em') {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic text-slate-300">
          {childNodes}
        </em>
      );
    } else if (tag === 'code' || tag === 'pre') {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-slate-950/90 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 border border-slate-800/80"
        >
          {childNodes}
        </code>
      );
    } else if (tag === 'u') {
      nodes.push(
        <span key={`${keyPrefix}-u-${idx++}`} className="underline">
          {childNodes}
        </span>
      );
    } else if (tag === 's') {
      nodes.push(
        <span key={`${keyPrefix}-s-${idx++}`} className="line-through text-slate-500">
          {childNodes}
        </span>
      );
    } else if (tag === 'a') {
      const hrefMatch = attrs.match(/href\s*=\s*["']([^"']+)["']/i);
      const rawHref = hrefMatch ? decodeHtmlEntities(hrefMatch[1]) : '';
      if (rawHref && isSafeExternalHref(rawHref)) {
        nodes.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={rawHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-400 underline underline-offset-2 hover:text-sky-300"
          >
            {childNodes}
          </a>
        );
      } else {
        nodes.push(<React.Fragment key={`${keyPrefix}-a-${idx++}`}>{childNodes}</React.Fragment>);
      }
    } else {
      nodes.push(<React.Fragment key={`${keyPrefix}-x-${idx++}`}>{childNodes}</React.Fragment>);
    }

    remaining = remaining.slice(match.index + match[0].length);
  }

  return nodes;
}

export default function TelegramMiniAppPage() {
  const [lang, setLang] = useState<Language>('en');
  const [activeTab, setActiveTab] = useState<MiniTab>('agent');
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [selectedCommId, setSelectedCommId] = useState<string>('');
  const [requests, setRequests] = useState<NeedSignalRequest[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [memberships, setMemberships] = useState<CommunityMembership[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [personalGoals, setPersonalGoals] = useState<PersonalGoal[]>([]);
  const [portfolioItems, setPortfolioItems] = useState<OutcomePortfolioItem[]>([]);
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);
  const [experienceState, setExperienceState] = useState<CommunityExperienceState | null>(null);
  const [quickGoalTitle, setQuickGoalTitle] = useState('');
  const [quickPfTitle, setQuickPfTitle] = useState('');
  const [quickAnnounceText, setQuickAnnounceText] = useState('');
  const [qotdDraft, setQotdDraft] = useState('');
  const [miniRefUrl, setMiniRefUrl] = useState('');

  const [isBooting, setIsBooting] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [needsCommunityChoice, setNeedsCommunityChoice] = useState(false);
  const [isLaunchingPicker, setIsLaunchingPicker] = useState(false);

  // Bot Agent Conversation State
  const [agentMessages, setAgentMessages] = useState<AgentMessage[]>([]);
  const [agentInput, setAgentInput] = useState('');
  const [isAgentBusy, setIsAgentBusy] = useState(false);
  const [activeWizard, setActiveWizard] = useState<{ flow: string; step: string } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const initializedAgentCommRef = useRef<string>('');

  // Structured tab forms
  const [showNewReq, setShowNewReq] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqPriority, setReqPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');

  const [offerReqId, setOfferReqId] = useState<string | null>(null);
  const [offerText, setOfferText] = useState('');

  const [evidenceTaskId, setEvidenceTaskId] = useState<string | null>(null);
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');

  const [showNewPoll, setShowNewPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('');

  const [showNewContrib, setShowNewContrib] = useState(false);
  const [contribTitle, setContribTitle] = useState('');
  const [contribDesc, setContribDesc] = useState('');
  const [contribEvidenceUrl, setContribEvidenceUrl] = useState('');
  const [contribCategoryId, setContribCategoryId] = useState('');

  const [reviewingContribId, setReviewingContribId] = useState<string | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'revision_requested' | 'rejected'>('revision_requested');
  const [reviewReason, setReviewReason] = useState('');

  const [resubmitContribId, setResubmitContribId] = useState<string | null>(null);
  const [resubmitUrl, setResubmitUrl] = useState('');
  const [resubmitNote, setResubmitNote] = useState('');

  const [groupLaunchInfo, setGroupLaunchInfo] = useState<{
    groupTitle?: string;
    groupChatId?: string;
    launchedFromGroup: boolean;
  } | null>(null);

  const isAr = lang === 'ar';

  const scrollChatToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (chatScrollRef.current) {
        chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
      }
    });
  }, []);

  const loadWorkspace = useCallback(async (commOverride?: string) => {
    setIsRefreshing(true);
    try {
      const targetComm = commOverride || selectedCommId;
      const query = targetComm ? `?communityId=${encodeURIComponent(targetComm)}` : '';
      const res = await fetch(`/api/data${query}`, {
        credentials: 'include',
        cache: 'no-store'
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success || !json.data) {
        setAuthError(json.error || 'Failed to load Community OS workspace');
        return;
      }
      const d = json.data;
      if (!d.authUser) {
        setAuthUser(null);
        return;
      }
      setAuthUser(d.authUser);
      const accessibleComms: Community[] = Array.isArray(d.communities) ? d.communities : [];
      setCommunities(accessibleComms);
      const hasExplicitMatch = Boolean(targetComm && accessibleComms.some((c) => c.id === targetComm));
      const mustChoose = !hasExplicitMatch && accessibleComms.length > 1;
      setNeedsCommunityChoice(mustChoose);
      const effectiveCommId = hasExplicitMatch
        ? (targetComm as string)
        : accessibleComms.length === 1
          ? accessibleComms[0].id
          : '';
      if (effectiveCommId !== selectedCommId) {
        setSelectedCommId(effectiveCommId);
      }

      setRequests((d.requests || []).filter((r: NeedSignalRequest) => !effectiveCommId || r.communityId === effectiveCommId));
      setOffers((d.offers || []).filter((o: Offer) => !effectiveCommId || o.communityId === effectiveCommId));
      setTasks((d.tasks || []).filter((t: PlanTask) => !effectiveCommId || t.communityId === effectiveCommId));
      setContributions((d.contributions || []).filter((c: Contribution) => !effectiveCommId || c.communityId === effectiveCommId));
      setMemberships(Array.isArray(d.memberships) ? d.memberships : []);
      setPolls((d.polls || []).filter((p: Poll) => !effectiveCommId || p.communityId === effectiveCommId));
      setEvents((d.events || []).filter((e: CommunityEvent) => !effectiveCommId || e.communityId === effectiveCommId));
      setCommitments((d.commitments || []).filter((c: Commitment) => !effectiveCommId || c.communityId === effectiveCommId));
      setNotifications(Array.isArray(d.notifications) ? d.notifications : []);
      setPersonalGoals(Array.isArray(d.personalGoals) ? d.personalGoals : []);
      setPortfolioItems(Array.isArray(d.portfolioItems) ? d.portfolioItems : []);
      setSavedItems(Array.isArray(d.savedItems) ? d.savedItems : []);
      setExperienceState(d.experienceState || null);
      setAuthError(null);
    } catch (err: any) {
      setAuthError(err?.message || 'Network error loading workspace');
    } finally {
      setIsRefreshing(false);
    }
  }, [selectedCommId]);

  const loadAgentGreeting = useCallback(
    async (commId: string, langOverride?: Language, resetHistory = false) => {
      setIsAgentBusy(true);
      try {
        const useLang = langOverride || lang;
        const params = new URLSearchParams({ lang: useLang });
        if (commId) params.set('communityId', commId);
        const res = await fetch(`/api/telegram/miniapp-agent?${params.toString()}`, {
          credentials: 'include',
          cache: 'no-store'
        });
        const data = (await res.json()) as any;
        if (res.ok && data.success) {
          const msgId = data.messageId || Date.now();
          const welcomeMsg: AgentMessage = {
            id: `bot_boot_${Date.now()}`,
            sender: 'bot',
            text: data.text || '',
            isHtml: true,
            messageId: msgId,
            buttons: Array.isArray(data.buttons) ? data.buttons : [],
            timestamp: new Date().toISOString()
          };
          setActiveWizard(data.activeWizard || null);
          setAgentMessages((prev) => (resetHistory || prev.length === 0 ? [welcomeMsg] : [...prev, welcomeMsg]));
          initializedAgentCommRef.current = commId || '__default__';
          scrollChatToBottom();
        }
      } catch {
        // Silent fallback; user can retry or use composer
      } finally {
        setIsAgentBusy(false);
      }
    },
    [lang, scrollChatToBottom]
  );

  const bootMiniApp = useCallback(async () => {
    setIsBooting(true);
    setAuthError(null);
    try {
      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const urlCommId = params?.get('comm') || params?.get('communityId') || undefined;

      const tg =
        typeof window !== 'undefined'
          ? ((window as unknown as { Telegram?: { WebApp?: TelegramWebAppInstance } }).Telegram?.WebApp ?? undefined)
          : undefined;
      tg?.ready?.();
      tg?.expand?.();

      const startParam =
        (tg?.initDataUnsafe?.start_param || params?.get('tgWebAppStartParam') || '').trim() || undefined;
      if (urlCommId) {
        setSelectedCommId(urlCommId);
      }

      const tgLang = tg?.initDataUnsafe?.user?.language_code;
      const initialLang: Language = tgLang && tgLang.toLowerCase().startsWith('ar') ? 'ar' : 'en';
      if (initialLang === 'ar') {
        setLang('ar');
      }

      const unsafeChat = tg?.initDataUnsafe?.chat;
      const unsafeChatType = (unsafeChat?.type || tg?.initDataUnsafe?.chat_type || '').toLowerCase();
      if (unsafeChatType === 'group' || unsafeChatType === 'supergroup') {
        setGroupLaunchInfo({
          launchedFromGroup: true,
          groupChatId: unsafeChat?.id ? String(unsafeChat.id) : undefined,
          groupTitle: unsafeChat?.title || undefined
        });
      }

      const initData = (tg?.initData || '').trim();
      if (initData) {
        const authRes = await fetch('/api/auth/telegram/miniapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            initData,
            communityId: urlCommId || startParam,
            startParam
          })
        });
        const authJson = (await authRes.json()) as any;
        if (!authRes.ok || !authJson.success) {
          setAuthError(authJson.error || 'Telegram Mini App verification failed.');
          setIsBooting(false);
          return;
        }
        if (authJson.launchedFromGroup || authJson.groupChatId) {
          setGroupLaunchInfo({
            launchedFromGroup: Boolean(authJson.launchedFromGroup),
            groupChatId: authJson.groupChatId || undefined,
            groupTitle: authJson.groupTitle || undefined
          });
        }
        const resolvedComm = authJson.communityId || urlCommId || '';
        setNeedsCommunityChoice(Boolean(authJson.needsCommunityChoice && !resolvedComm));
        if (resolvedComm) {
          setSelectedCommId(resolvedComm);
        }
        await loadWorkspace(resolvedComm);
        if (resolvedComm) {
          await loadAgentGreeting(resolvedComm, initialLang, true);
        }
      } else {
        await loadWorkspace(urlCommId);
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to initialize Telegram Mini App.');
    } finally {
      setIsBooting(false);
    }
  }, [loadAgentGreeting, loadWorkspace]);

  useEffect(() => {
    const timer = setTimeout(() => {
      bootMiniApp();
    }, 100);
    return () => clearTimeout(timer);
  }, [bootMiniApp]);

  // Ensure Agent initializes once workspace resolves a chosen community
  useEffect(() => {
    if (!authUser || isBooting || needsCommunityChoice) return;
    if (!selectedCommId && communities.length > 1) return;
    const key = selectedCommId || '__default__';
    if (initializedAgentCommRef.current !== key && agentMessages.length === 0) {
      loadAgentGreeting(selectedCommId, lang, true);
    }
  }, [authUser, isBooting, needsCommunityChoice, selectedCommId, communities.length, lang, agentMessages.length, loadAgentGreeting]);

  const handleNativeTelegramChatPicker = async (mode: 'member' | 'owner' = 'member') => {
    setIsLaunchingPicker(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/chat-picker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode, action: 'prepare', lang })
      });
      const data = (await res.json()) as any;
      const fallbackUrl: string =
        data?.fallbackBotUrl ||
        `https://t.me/CommunityOutcomeBot?start=${mode === 'owner' ? 'pick_owner_group' : 'pick_group'}`;

      const tg =
        typeof window !== 'undefined'
          ? ((window as unknown as { Telegram?: { WebApp?: TelegramWebAppInstance } }).Telegram?.WebApp ?? undefined)
          : undefined;

      // Official Telegram Bot API 9.6 native Mini App sheet when supported by client + API
      if (res.ok && data?.prepared && data?.buttonId && typeof tg?.requestChat === 'function') {
        tg.requestChat(data.buttonId, async (confirmed: boolean) => {
          if (confirmed) {
            setFeedback({
              type: 'success',
              text: isAr
                ? 'تم إرسال اختيار المجموعة للتحقق. جاري تحديث مجتمعاتك...'
                : 'Group selection sent for server verification. Refreshing your communities...'
            });
            setTimeout(() => loadWorkspace(selectedCommId), 1200);
          }
        });
        return;
      }

      // Safe fallback for older Telegram clients: open official request_chat picker in bot DM
      if (typeof tg?.openTelegramLink === 'function') {
        tg.openTelegramLink(fallbackUrl);
      } else if (typeof window !== 'undefined') {
        window.location.href = fallbackUrl;
      }
      setFeedback({
        type: 'success',
        text: isAr
          ? 'تم فتح منتقي المجموعات الرسمي في محادثة البوت.'
          : 'Opened the official Telegram group selector inside the bot chat.'
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to launch group picker.' });
    } finally {
      setIsLaunchingPicker(false);
    }
  };

  const sendAgentCommand = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || isAgentBusy) return;

    const userMsg: AgentMessage = {
      id: `usr_${Date.now()}`,
      sender: 'user',
      text: clean,
      isHtml: false,
      timestamp: new Date().toISOString()
    };
    setAgentMessages((prev) => [...prev, userMsg]);
    setAgentInput('');
    setIsAgentBusy(true);
    scrollChatToBottom();

    try {
      const res = await fetch('/api/telegram/miniapp-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          text: clean,
          communityId: selectedCommId || undefined,
          lang
        })
      });
      const data = (await res.json()) as any;
      if (!res.ok || !data.success) {
        setAgentMessages((prev) => [
          ...prev,
          {
            id: `bot_err_${Date.now()}`,
            sender: 'bot',
            text: data.error || (isAr ? 'تعذر تنفيذ الطلب.' : 'Failed to execute bot command.'),
            isHtml: false,
            timestamp: new Date().toISOString()
          }
        ]);
        return;
      }

      setActiveWizard(data.activeWizard || null);
      const botMsg: AgentMessage = {
        id: `bot_${Date.now()}`,
        sender: 'bot',
        text: data.text || '',
        isHtml: true,
        messageId: data.messageId || Date.now(),
        buttons: Array.isArray(data.buttons) ? data.buttons : [],
        timestamp: new Date().toISOString()
      };
      setAgentMessages((prev) => [...prev, botMsg]);

      const nextComm = data.communityId || selectedCommId;
      if (data.communityId && data.communityId !== selectedCommId) {
        setSelectedCommId(data.communityId);
        initializedAgentCommRef.current = data.communityId;
      }
      if (data.shouldRefreshWorkspace) {
        await loadWorkspace(nextComm);
      }
    } catch (err: any) {
      setAgentMessages((prev) => [
        ...prev,
        {
          id: `bot_err_${Date.now()}`,
          sender: 'bot',
          text: err?.message || (isAr ? 'خطأ في الاتصال بالخادم.' : 'Network error reaching bot agent.'),
          isHtml: false,
          timestamp: new Date().toISOString()
        }
      ]);
    } finally {
      setIsAgentBusy(false);
      scrollChatToBottom();
    }
  };

  const handleAgentButtonClick = async (btn: AgentButton, sourceMsg: AgentMessage) => {
    if (btn.url) {
      if (isSafeExternalHref(btn.url)) {
        const tg =
          typeof window !== 'undefined'
            ? ((window as unknown as { Telegram?: { WebApp?: TelegramWebAppInstance } }).Telegram?.WebApp ?? undefined)
            : undefined;
        if (tg?.openLink && /^https?:\/\//i.test(btn.url)) {
          tg.openLink(btn.url);
        } else if (typeof window !== 'undefined') {
          window.location.assign(btn.url);
        }
      }
      return;
    }
    if (!btn.callbackData || isAgentBusy) return;

    setIsAgentBusy(true);
    try {
      const res = await fetch('/api/telegram/miniapp-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          callbackData: btn.callbackData,
          messageId: sourceMsg.messageId || Date.now(),
          communityId: selectedCommId || undefined,
          lang
        })
      });
      const data = (await res.json()) as any;
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isAr ? 'فشل تنفيذ الإجراء' : 'Button action failed') });
        return;
      }

      setActiveWizard(data.activeWizard || null);
      const nextButtons: AgentButton[][] = Array.isArray(data.buttons) ? data.buttons : [];

      if (data.method === 'editMessageText' && sourceMsg.id) {
        setAgentMessages((prev) =>
          prev.map((m) =>
            m.id === sourceMsg.id
              ? {
                  ...m,
                  text: data.text || m.text,
                  isHtml: true,
                  buttons: nextButtons,
                  timestamp: new Date().toISOString()
                }
              : m
          )
        );
      } else {
        setAgentMessages((prev) => [
          ...prev,
          {
            id: `usr_cb_${Date.now()}`,
            sender: 'user',
            text: btn.text,
            isHtml: false,
            timestamp: new Date().toISOString()
          },
          {
            id: `bot_cb_${Date.now()}`,
            sender: 'bot',
            text: data.text || '',
            isHtml: true,
            messageId: data.messageId || Date.now(),
            buttons: nextButtons,
            timestamp: new Date().toISOString()
          }
        ]);
        scrollChatToBottom();
      }

      const nextComm = data.communityId || selectedCommId;
      if (data.communityId && data.communityId !== selectedCommId) {
        setSelectedCommId(data.communityId);
        initializedAgentCommRef.current = data.communityId;
      }
      if (data.shouldRefreshWorkspace || btn.callbackData.startsWith('switch_comm:')) {
        await loadWorkspace(nextComm);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setIsAgentBusy(false);
    }
  };

  const callAction = async (action: string, payload: Record<string, any>, successMsg: string) => {
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, payload })
      });
      const data = (await res.json()) as any;
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isAr ? 'فشل تنفيذ الإجراء' : 'Action failed') });
        return false;
      }
      setFeedback({ type: 'success', text: successMsg });
      await loadWorkspace(selectedCommId);
      return true;
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error' });
      return false;
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommId || !reqTitle.trim()) return;
    const ok = await callAction(
      'create_request',
      {
        communityId: selectedCommId,
        title: reqTitle.trim(),
        description: reqDesc.trim() || reqTitle.trim(),
        priority: reqPriority
      },
      isAr ? 'تم نشر طلب المساعدة بنجاح.' : 'Help request published.'
    );
    if (ok) {
      setReqTitle('');
      setReqDesc('');
      setShowNewReq(false);
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerReqId || !offerText.trim()) return;
    const ok = await callAction(
      'create_offer',
      {
        requestId: offerReqId,
        communityId: selectedCommId,
        proposedHelp: offerText.trim()
      },
      isAr ? 'تم إرسال عرض المساعدة.' : 'Offer submitted.'
    );
    if (ok) {
      setOfferReqId(null);
      setOfferText('');
    }
  };

  const handleCompleteTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidenceTaskId || !evidenceUrl.trim()) return;
    const ok = await callAction(
      'complete_task',
      {
        taskId: evidenceTaskId,
        evidenceUrl: evidenceUrl.trim(),
        description: evidenceNote.trim() || 'Submitted via Telegram Mini App'
      },
      isAr ? 'تم تسليم الإثبات للمراجعة.' : 'Evidence submitted for review.'
    );
    if (ok) {
      setEvidenceTaskId(null);
      setEvidenceUrl('');
      setEvidenceNote('');
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommId || !pollQuestion.trim()) return;
    const opts = pollOptionsText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (opts.length < 2) {
      setFeedback({
        type: 'error',
        text: isAr ? 'أدخل خيارين على الأقل مفصولين بسطر أو فاصلة.' : 'Please provide at least 2 options.'
      });
      return;
    }
    const ok = await callAction(
      'create_poll',
      {
        communityId: selectedCommId,
        question: pollQuestion.trim(),
        alternatives: opts.map((text) => ({ text }))
      },
      isAr ? 'تم نشر التصويت بنجاح.' : 'Poll published.'
    );
    if (ok) {
      setPollQuestion('');
      setPollOptionsText('');
      setShowNewPoll(false);
    }
  };

  const formatCommunityOptionLabel = (c: Community): string => {
    const tags: string[] = [];
    if (c.telegramConfig?.connected) {
      tags.push(`TG${c.telegramConfig.groupTitle ? `: ${c.telegramConfig.groupTitle}` : ''}`);
    }
    if (c.discordConfig?.connected) {
      tags.push(`DC${c.discordConfig.serverName ? `: ${c.discordConfig.serverName}` : ''}`);
    }
    return tags.length > 0 ? `${c.name} (${tags.join(' | ')})` : c.name;
  };

  const handleSubmitContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommId || !contribTitle.trim() || !contribEvidenceUrl.trim()) return;
    const categoryId =
      contribCategoryId ||
      activeCommunity?.contributionCategories?.[0]?.id ||
      'cat_core';
    const ok = await callAction(
      'submit_contribution',
      {
        communityId: selectedCommId,
        categoryId,
        title: contribTitle.trim(),
        description: contribDesc.trim() || contribTitle.trim(),
        evidence: [
          {
            id: `evi_${Date.now()}`,
            type: 'link',
            url: contribEvidenceUrl.trim(),
            description: isAr ? 'مُرسل عبر Telegram Mini App' : 'Submitted via Telegram Mini App',
            submittedAt: new Date().toISOString()
          }
        ]
      },
      isAr ? 'تم إرسال المساهمة للمراجعة.' : 'Contribution submitted for review.'
    );
    if (ok) {
      setContribTitle('');
      setContribDesc('');
      setContribEvidenceUrl('');
      setShowNewContrib(false);
    }
  };

  const handleReviewContribution = async (
    contributionId: string,
    decision: 'verified' | 'rejected' | 'revision_requested',
    reason?: string
  ) => {
    const cleanReason =
      (reason || '').trim() ||
      (decision === 'verified'
        ? isAr
          ? `تم التوثيق بواسطة ${authUser?.name || 'Reviewer'} عبر Telegram Mini App`
          : `Verified by ${authUser?.name || 'Reviewer'} via Telegram Mini App`
        : '');
    if (decision !== 'verified' && cleanReason.length < 4) {
      setFeedback({
        type: 'error',
        text: isAr ? 'أدخل سبباً واضحاً (4 أحرف على الأقل).' : 'Please enter a short reason (at least 4 characters).'
      });
      return;
    }
    const ok = await callAction(
      'review_contribution',
      { contributionId, decision, reason: cleanReason },
      decision === 'verified'
        ? isAr
          ? 'تم اعتماد المساهمة وتوثيقها!'
          : 'Contribution verified!'
        : decision === 'rejected'
        ? isAr
          ? 'تم رفض المساهمة وإشعار العضو.'
          : 'Contribution rejected and member notified.'
        : isAr
        ? 'تم طلب تعديل/توضيح وإشعار العضو.'
        : 'Revision requested and member notified.'
    );
    if (ok) {
      setReviewingContribId(null);
      setReviewReason('');
    }
  };

  const handleResubmitContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitContribId || !resubmitUrl.trim()) return;
    const ok = await callAction(
      'resubmit_contribution',
      {
        contributionId: resubmitContribId,
        evidenceUrl: resubmitUrl.trim(),
        description: resubmitNote.trim() || undefined
      },
      isAr ? 'تم إعادة إرسال المساهمة للمراجعة.' : 'Contribution resubmitted for review.'
    );
    if (ok) {
      setResubmitContribId(null);
      setResubmitUrl('');
      setResubmitNote('');
    }
  };

  const activeCommunity = communities.find((c) => c.id === selectedCommId) || null;
  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const pendingContribsCount = contributions.filter((c) => c.reviewStatus === 'pending').length;
  const userMembershipInActive = memberships.find(
    (m) => m.userId === authUser?.id && m.communityId === selectedCommId && (!m.status || m.status === 'verified')
  );
  const canReviewContributions = Boolean(
    authUser &&
      (authUser.platformRole === 'platform_admin' ||
        activeCommunity?.ownerId === authUser.id ||
        (userMembershipInActive &&
          ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(userMembershipInActive.role)))
  );

  const quickCommands = isAr
    ? [
        { label: '🏠 المركز', cmd: '/hub' },
        ...(communities.length > 1 ? [{ label: '🔄 تبديل المجموعة', cmd: '/switch' }] : []),
        { label: '🆘 الطلبات', cmd: '/requests' },
        { label: '➕ طلب مساعدة', cmd: '/help_request' },
        { label: '🎯 مهامي', cmd: '/mytasks' },
        { label: '📋 المهام', cmd: '/tasks' },
        { label: '📤 مساهمة', cmd: '/contribution' },
        { label: '🗳️ التصويت', cmd: '/polls' },
        { label: '📅 الفعاليات', cmd: '/events' },
        { label: '🎖️ جوازي', cmd: '/passport' },
        { label: '📌 التزاماتي', cmd: '/commitments' }
      ]
    : [
        { label: '🏠 Hub', cmd: '/hub' },
        ...(communities.length > 1 ? [{ label: '🔄 Switch Group', cmd: '/switch' }] : []),
        { label: '🆘 Requests', cmd: '/requests' },
        { label: '➕ New Request', cmd: '/help_request' },
        { label: '🎯 My Tasks', cmd: '/mytasks' },
        { label: '📋 Tasks', cmd: '/tasks' },
        { label: '📤 Log Work', cmd: '/contribution' },
        { label: '🗳️ Polls', cmd: '/polls' },
        { label: '📅 Events', cmd: '/events' },
        { label: '🎖️ Passport', cmd: '/passport' },
        { label: '📌 Commitments', cmd: '/commitments' }
      ];

  const syncedGroupLabel =
    groupLaunchInfo?.groupTitle ||
    activeCommunity?.telegramConfig?.groupTitle ||
    (groupLaunchInfo?.groupChatId ? `#${groupLaunchInfo.groupChatId}` : undefined);

  const renderBotAgentPanel = () => (
    <section
      aria-label={isAr ? 'وكيل بوت تيليغرام' : 'Telegram Bot Agent'}
      className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden h-[calc(100vh-148px)] min-h-[460px] max-h-[760px]"
    >
      {/* Agent Strip Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 shrink-0">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-white truncate">
                {isAr ? 'وكيل بوت المجتمع' : 'Community Bot Agent'}
              </span>
              {(groupLaunchInfo?.launchedFromGroup || activeCommunity?.telegramConfig?.connected) && (
                <span className="inline-flex items-center rounded border border-emerald-700/50 bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 shrink-0">
                  {syncedGroupLabel
                    ? isAr
                      ? `متزامن: ${syncedGroupLabel}`
                      : `Group: ${syncedGroupLabel}`
                    : isAr
                    ? 'متزامن مع المجموعة'
                    : 'Group Synced'}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {activeCommunity
                ? `${requests.length} ${isAr ? 'طلبات' : 'requests'} · ${tasks.length} ${isAr ? 'مهام' : 'tasks'} · ${polls.length} ${isAr ? 'تصويت' : 'polls'}`
                : isAr
                ? 'أوامر تيليغرام التفاعلية'
                : 'Live Telegram Bot commands'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {communities.length > 1 && (
            <button
              type="button"
              onClick={() => sendAgentCommand('/switch')}
              disabled={isAgentBusy}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-700/60 bg-sky-950/40 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-900/50 min-h-[36px]"
              title={isAr ? 'تبديل المجموعة أو الخادم' : 'Switch Group / Server'}
            >
              <span>🔄 {isAr ? 'تبديل' : 'Switch'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => loadAgentGreeting(selectedCommId, lang, true)}
            disabled={isAgentBusy}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:text-white min-h-[36px]"
            title={isAr ? 'إعادة فتح القائمة الرئيسية' : 'Reset to Hub Menu'}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{isAr ? 'القائمة' : 'Menu'}</span>
          </button>
        </div>
      </div>

      {/* Chat Stream */}
      <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3.5 scroll-smooth">
        {agentMessages.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-center text-xs text-slate-400">
            {isAr ? 'جاري تشغيل وكيل البوت...' : 'Starting Telegram Bot Agent...'}
          </div>
        ) : (
          agentMessages.map((msg) => {
            const isBot = msg.sender === 'bot';
            return (
              <div key={msg.id} className={`flex flex-col ${isBot ? 'items-start' : 'items-end'}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    isBot
                      ? 'border border-slate-800 bg-slate-950/85 text-slate-200'
                      : 'bg-sky-600 text-white font-medium'
                  }`}
                >
                  {msg.isHtml ? renderTelegramHtmlNodes(msg.text, msg.id) : msg.text}
                </div>

                {/* Inline Telegram Keyboard Grid */}
                {isBot && msg.buttons && msg.buttons.length > 0 && (
                  <div className="mt-2 w-full max-w-[94%] space-y-1.5">
                    {msg.buttons.map((row, rIdx) => (
                      <div
                        key={`${msg.id}-row-${rIdx}`}
                        className={`grid gap-1.5 ${row.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}
                      >
                        {row.map((btn, bIdx) =>
                          btn.url ? (
                            <a
                              key={`${msg.id}-btn-${rIdx}-${bIdx}`}
                              href={btn.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2 text-[11px] font-medium text-sky-300 hover:bg-slate-800 min-h-[42px] text-center"
                            >
                              <span className="truncate">{btn.text}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          ) : (
                            <button
                              key={`${msg.id}-btn-${rIdx}-${bIdx}`}
                              type="button"
                              disabled={isAgentBusy}
                              onClick={() => handleAgentButtonClick(btn, msg)}
                              className="flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/90 px-2.5 py-2 text-[11px] font-medium text-slate-100 hover:border-sky-500/60 hover:bg-slate-800 disabled:opacity-50 min-h-[42px] text-center transition-colors"
                            >
                              <span className="line-clamp-2">{btn.text}</span>
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {isAgentBusy && (
          <div className="text-[11px] text-slate-400 px-1">
            {isAr ? 'البوت ينفّذ الأمر...' : 'Bot processing...'}
          </div>
        )}
      </div>

      {/* Active Wizard Banner + Quick Command Chips + Composer */}
      <div className="border-t border-slate-800 bg-slate-950/85 p-2.5 space-y-2 shrink-0">
        {activeWizard && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-700/50 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
            <span className="truncate">
              {isAr
                ? `معالج نشط: ${activeWizard.flow} (${activeWizard.step}) — أرسل ردك أو اضغط إلغاء`
                : `Active wizard: ${activeWizard.flow} · step: ${activeWizard.step}`}
            </span>
            <button
              type="button"
              disabled={isAgentBusy}
              onClick={() => sendAgentCommand('/cancel')}
              className="inline-flex items-center gap-1 rounded bg-amber-900/60 px-2 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-800 shrink-0 min-h-[30px]"
            >
              <X className="h-3 w-3" />
              <span>{isAr ? 'إلغاء' : 'Cancel'}</span>
            </button>
          </div>
        )}

        {/* Horizontal Single-Row Quick Commands */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {quickCommands.map((qc) => (
            <button
              key={qc.cmd}
              type="button"
              disabled={isAgentBusy}
              onClick={() => sendAgentCommand(qc.cmd)}
              className="shrink-0 whitespace-nowrap rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:border-sky-500/60 hover:text-white disabled:opacity-50 min-h-[36px]"
            >
              {qc.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendAgentCommand(agentInput);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={agentInput}
            onChange={(e) => setAgentInput(e.target.value)}
            placeholder={
              activeWizard
                ? isAr
                  ? 'أدخل ردك للخطوة الحالية...'
                  : `Reply for ${activeWizard.step}...`
                : isAr
                ? 'اكتب أمراً (/hub) أو طلباً مثل: مهامي، تصويت، طلب مساعدة...'
                : 'Type /command or ask: my tasks, requests, new request: ...'
            }
            className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none min-h-[44px]"
          />
          <button
            type="submit"
            disabled={isAgentBusy || !agentInput.trim()}
            aria-label={isAr ? 'إرسال' : 'Send'}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 transition-colors"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </section>
  );

  const renderWorkspaceContent = (tabToRender: Exclude<MiniTab, 'agent'>) => {
    if (tabToRender === 'rooms') {
      return <MiniAppOpenRoomsTab lang={lang} />;
    }
    if (tabToRender === 'requests') {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {isAr ? `طلبات المساعدة (${requests.length})` : `NeedSignal Requests (${requests.length})`}
            </h2>
            <button
              type="button"
              onClick={() => setShowNewReq((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? 'طلب جديد' : 'New Request'}</span>
            </button>
          </div>

          {showNewReq && (
            <form onSubmit={handleCreateRequest} className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2.5">
              <input
                type="text"
                required
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder={isAr ? 'عنوان طلب المساعدة...' : 'Help request title...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              <textarea
                rows={2}
                value={reqDesc}
                onChange={(e) => setReqDesc(e.target.value)}
                placeholder={isAr ? 'تفاصيل المطلوب...' : 'Describe what help you need...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <div className="flex items-center justify-between gap-2">
                <select
                  value={reqPriority}
                  onChange={(e) => setReqPriority(e.target.value as any)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white min-h-[40px]"
                >
                  <option value="low">{isAr ? 'منخفضة' : 'Low'}</option>
                  <option value="medium">{isAr ? 'متوسطة' : 'Medium'}</option>
                  <option value="high">{isAr ? 'عالية' : 'High'}</option>
                  <option value="urgent">{isAr ? 'عاجلة' : 'Urgent'}</option>
                </select>
                <button type="submit" className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white min-h-[40px]">
                  {isAr ? 'نشر الطلب' : 'Publish'}
                </button>
              </div>
            </form>
          )}

          {requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد طلبات حالياً.' : 'No requests in this community yet.'}
            </div>
          ) : (
            requests.map((r) => {
              const reqOffers = offers.filter((o) => o.requestId === r.id);
              const canOffer = r.creatorId !== authUser?.id && ['open', 'receiving_offers', 'matched'].includes(r.status);
              return (
                <div key={r.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">{r.title}</h3>
                    <span className="text-[11px] font-mono text-sky-300 uppercase shrink-0">{r.status}</span>
                  </div>
                  <p className="text-xs text-slate-400">{r.description}</p>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                    <span>
                      {isAr ? `${reqOffers.length} عروض` : `${reqOffers.length} offer(s)`} · {r.priority}
                    </span>
                    {canOffer && (
                      <button
                        type="button"
                        onClick={() => setOfferReqId(offerReqId === r.id ? null : r.id)}
                        className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-1.5 text-[11px] font-semibold text-sky-300 min-h-[36px]"
                      >
                        {isAr ? 'تقديم عرض مساعدة' : 'Offer Help'}
                      </button>
                    )}
                  </div>
                  {offerReqId === r.id && (
                    <form onSubmit={handleSubmitOffer} className="pt-2 space-y-2 border-t border-slate-800">
                      <input
                        type="text"
                        required
                        value={offerText}
                        onChange={(e) => setOfferText(e.target.value)}
                        placeholder={isAr ? 'اشرح كيف ستساعد...' : 'Describe your approach & ETA...'}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                      />
                      <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white min-h-[38px]">
                        {isAr ? 'إرسال العرض' : 'Send Offer'}
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      );
    }

    if (tabToRender === 'tasks') {
      return (
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {isAr ? `مهام QuestLoop (${tasks.length})` : `QuestLoop Tasks (${tasks.length})`}
          </h2>
          {tasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد مهام مسجلة حالياً.' : 'No tasks in this community yet.'}
            </div>
          ) : (
            tasks.map((task) => {
              const isAssignee = task.assigneeId === authUser?.id;
              return (
                <div key={task.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">{task.title}</h3>
                    <span className="text-[11px] font-mono text-emerald-300 uppercase shrink-0">{task.status}</span>
                  </div>
                  <p className="text-xs text-slate-400">{task.description}</p>

                  {(task.checklist || []).length > 0 && (
                    <div className="space-y-1 pt-1">
                      {task.checklist.map((chk) => (
                        <button
                          key={chk.id}
                          type="button"
                          onClick={() =>
                            callAction(
                              'update_checklist',
                              { taskId: task.id, checklistId: chk.id, completed: !chk.completed },
                              isAr ? 'تم تحديث قائمة التحقق' : 'Checklist updated'
                            )
                          }
                          className="w-full flex items-center gap-2 text-start text-xs text-slate-300 py-1.5 px-2.5 rounded-lg bg-slate-950/60 min-h-[38px]"
                        >
                          <CheckCircle2
                            className={`h-3.5 w-3.5 shrink-0 ${chk.completed ? 'text-emerald-400' : 'text-slate-600'}`}
                          />
                          <span className={chk.completed ? 'line-through text-slate-500' : ''}>{chk.item}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {!['completed', 'under_review'].includes(task.status) ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!task.assigneeId && (
                        <button
                          type="button"
                          onClick={() =>
                            callAction('claim_task', { taskId: task.id }, isAr ? 'تم استلام المهمة!' : 'Task claimed!')
                          }
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white min-h-[38px]"
                        >
                          {isAr ? 'استلام المهمة' : 'Claim Task'}
                        </button>
                      )}
                      {(isAssignee || !task.assigneeId) && (
                        <button
                          type="button"
                          onClick={() => setEvidenceTaskId(evidenceTaskId === task.id ? null : task.id)}
                          className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 min-h-[38px]"
                        >
                          {isAr ? 'تسليم الإثبات' : 'Submit Evidence'}
                        </button>
                      )}
                    </div>
                  ) : task.status === 'under_review' ? (
                    <div className="text-[11px] text-amber-300 font-medium pt-1">
                      {isAr ? '⏳ الإثبات مسلّم وبانتظار مراجعة المشرف' : '⏳ Evidence submitted and awaiting staff review'}
                    </div>
                  ) : null}

                  {evidenceTaskId === task.id && (
                    <form onSubmit={handleCompleteTask} className="pt-2 space-y-2 border-t border-slate-800">
                      <input
                        type="url"
                        required
                        value={evidenceUrl}
                        onChange={(e) => setEvidenceUrl(e.target.value)}
                        placeholder="https://github.com/... or https://..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white font-mono"
                      />
                      <input
                        type="text"
                        value={evidenceNote}
                        onChange={(e) => setEvidenceNote(e.target.value)}
                        placeholder={isAr ? 'ملخص الإنجاز...' : 'Deliverable note...'}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                      />
                      <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white min-h-[38px]">
                        {isAr ? 'إرسال للمراجعة' : 'Submit Proof'}
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      );
    }

    if (tabToRender === 'contributions') {
      const statusColorMap: Record<Contribution['reviewStatus'], string> = {
        pending: 'text-amber-300 border-amber-700/50 bg-amber-950/30',
        verified: 'text-emerald-300 border-emerald-700/50 bg-emerald-950/30',
        rejected: 'text-rose-300 border-rose-700/50 bg-rose-950/30',
        revision_requested: 'text-sky-300 border-sky-700/50 bg-sky-950/30',
        disputed: 'text-orange-300 border-orange-700/50 bg-orange-950/30'
      };
      const statusLabelMap: Record<Contribution['reviewStatus'], string> = isAr
        ? {
            pending: 'قيد المراجعة',
            verified: 'موثّقة',
            rejected: 'مرفوضة',
            revision_requested: 'مطلوب تعديل',
            disputed: 'متنازع عليها'
          }
        : {
            pending: 'pending',
            verified: 'verified',
            rejected: 'rejected',
            revision_requested: 'revision needed',
            disputed: 'disputed'
          };
      const categories = activeCommunity?.contributionCategories || [];

      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {isAr
                ? `المساهمات (${contributions.length}${pendingContribsCount ? ` · ${pendingContribsCount} بانتظار المراجعة` : ''})`
                : `Contributions (${contributions.length}${pendingContribsCount ? ` · ${pendingContribsCount} pending` : ''})`}
            </h2>
            <button
              type="button"
              onClick={() => setShowNewContrib((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white min-h-[40px] shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? 'تسجيل مساهمة' : 'Log Work'}</span>
            </button>
          </div>

          {showNewContrib && (
            <form onSubmit={handleSubmitContribution} className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2.5">
              <input
                type="text"
                required
                minLength={4}
                value={contribTitle}
                onChange={(e) => setContribTitle(e.target.value)}
                placeholder={isAr ? 'عنوان المساهمة...' : 'Contribution title...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              {categories.length > 0 && (
                <select
                  value={contribCategoryId || categories[0]?.id || ''}
                  onChange={(e) => setContribCategoryId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white min-h-[40px]"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {isAr && cat.nameAr ? cat.nameAr : cat.name}
                    </option>
                  ))}
                </select>
              )}
              <textarea
                rows={2}
                value={contribDesc}
                onChange={(e) => setContribDesc(e.target.value)}
                placeholder={isAr ? 'اشرح ما أنجزته والأثر الناتج...' : 'Describe what you delivered and its impact...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                required
                value={contribEvidenceUrl}
                onChange={(e) => setContribEvidenceUrl(e.target.value)}
                placeholder="https://github.com/... or https://docs.google.com/..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white font-mono"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewContrib(false)}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 min-h-[40px]"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white min-h-[40px]">
                  {isAr ? 'إرسال للمراجعة' : 'Submit Contribution'}
                </button>
              </div>
            </form>
          )}

          {contributions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد مساهمات مسجلة بعد.' : 'No contributions logged in this community yet.'}
            </div>
          ) : (
            contributions.map((cnt) => {
              const isOwn = cnt.memberId === authUser?.id;
              const canResubmit = isOwn && (cnt.reviewStatus === 'revision_requested' || cnt.reviewStatus === 'rejected');
              const canActReview = canReviewContributions && cnt.reviewStatus === 'pending' && !isOwn;
              const safeEvidence = (cnt.evidence || []).filter((ev) => ev.url && isSafeExternalHref(ev.url));
              return (
                <div key={cnt.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">{cnt.title}</h3>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase shrink-0 ${statusColorMap[cnt.reviewStatus]}`}
                    >
                      {statusLabelMap[cnt.reviewStatus]}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{cnt.description}</p>

                  {safeEvidence.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {safeEvidence.map((ev, idx) => (
                        <a
                          key={ev.id || idx}
                          href={ev.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 hover:border-sky-500/60"
                        >
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          <span>{isAr ? `دليل ${idx + 1}` : `Evidence ${idx + 1}`}</span>
                        </a>
                      ))}
                    </div>
                  )}

                  {cnt.decisionReason && (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-300">
                      <span className="font-semibold text-slate-200">{isAr ? 'ملاحظة المراجع: ' : 'Reviewer note: '}</span>
                      {cnt.decisionReason}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{new Date(cnt.submissionDate).toLocaleDateString()}</span>
                    {isOwn && <span className="text-sky-400">{isAr ? 'مساهمتك' : 'Your submission'}</span>}
                  </div>

                  {canActReview && (
                    <div className="space-y-2 pt-1 border-t border-slate-800">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleReviewContribution(cnt.id, 'verified')}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white min-h-[38px]"
                        >
                          {isAr ? '✅ اعتماد' : '✅ Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewingContribId(cnt.id);
                            setReviewDecision('revision_requested');
                            setReviewReason('');
                          }}
                          className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-1.5 text-[11px] font-semibold text-sky-300 min-h-[38px]"
                        >
                          {isAr ? '📝 طلب تعديل' : '📝 Request Info'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewingContribId(cnt.id);
                            setReviewDecision('rejected');
                            setReviewReason('');
                          }}
                          className="rounded-lg border border-rose-700/60 bg-rose-950/40 px-3 py-1.5 text-[11px] font-semibold text-rose-300 min-h-[38px]"
                        >
                          {isAr ? '❌ رفض' : '❌ Reject'}
                        </button>
                      </div>

                      {reviewingContribId === cnt.id && (
                        <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-950/70 p-2.5">
                          <input
                            type="text"
                            value={reviewReason}
                            onChange={(e) => setReviewReason(e.target.value)}
                            placeholder={
                              reviewDecision === 'rejected'
                                ? isAr
                                  ? 'سبب الرفض...'
                                  : 'Rejection reason...'
                                : isAr
                                ? 'ما المطلوب تعديله أو توضيحه؟'
                                : 'What updates are needed?'
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingContribId(null);
                                setReviewReason('');
                              }}
                              className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 min-h-[34px]"
                            >
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewContribution(cnt.id, reviewDecision, reviewReason)}
                              className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white min-h-[34px] ${
                                reviewDecision === 'rejected' ? 'bg-rose-600' : 'bg-sky-600'
                              }`}
                            >
                              {reviewDecision === 'rejected'
                                ? isAr
                                  ? 'تأكيد الرفض'
                                  : 'Confirm Reject'
                                : isAr
                                ? 'إرسال الطلب'
                                : 'Send Request'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {canResubmit && (
                    <div className="space-y-2 pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => setResubmitContribId(resubmitContribId === cnt.id ? null : cnt.id)}
                        className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-1.5 text-[11px] font-semibold text-sky-300 min-h-[38px]"
                      >
                        {isAr ? 'إعادة الإرسال بدليل محدّث' : 'Resubmit Updated Evidence'}
                      </button>
                      {resubmitContribId === cnt.id && (
                        <form onSubmit={handleResubmitContribution} className="space-y-2">
                          <input
                            type="url"
                            required
                            value={resubmitUrl}
                            onChange={(e) => setResubmitUrl(e.target.value)}
                            placeholder="https://..."
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white font-mono"
                          />
                          <input
                            type="text"
                            value={resubmitNote}
                            onChange={(e) => setResubmitNote(e.target.value)}
                            placeholder={isAr ? 'ملاحظة التحديث...' : 'What did you update?'}
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                          />
                          <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white min-h-[36px]">
                            {isAr ? 'إرسال التحديث' : 'Submit Update'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      );
    }

    if (tabToRender === 'polls') {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {isAr ? `استطلاعات Poll2Plan (${polls.length})` : `Poll2Plan Polls (${polls.length})`}
            </h2>
            <button
              type="button"
              onClick={() => setShowNewPoll((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? 'تصويت جديد' : 'New Poll'}</span>
            </button>
          </div>

          {showNewPoll && (
            <form onSubmit={handleCreatePoll} className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2.5">
              <input
                type="text"
                required
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder={isAr ? 'سؤال التصويت...' : 'Poll question...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              <textarea
                rows={3}
                required
                value={pollOptionsText}
                onChange={(e) => setPollOptionsText(e.target.value)}
                placeholder={
                  isAr
                    ? 'الخيارات (خيار في كل سطر أو مفصولة بفاصلة)...'
                    : 'Options (one per line or comma-separated)...'
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewPoll(false)}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 min-h-[40px]"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white min-h-[40px]">
                  {isAr ? 'نشر التصويت' : 'Publish Poll'}
                </button>
              </div>
            </form>
          )}

          {polls.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد استطلاعات حالياً.' : 'No polls in this community yet.'}
            </div>
          ) : (
            polls.map((poll) => {
              const totalVotes = poll.alternatives.reduce((sum, a) => sum + a.votes.length, 0);
              return (
                <div key={poll.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">
                      {isAr && poll.questionAr ? poll.questionAr : poll.question}
                    </h3>
                    <span className="text-[11px] font-mono text-indigo-300 uppercase shrink-0">{poll.status}</span>
                  </div>
                  <div className="space-y-1.5">
                    {poll.alternatives.map((alt) => {
                      const voted = alt.votes.includes(authUser?.id || '');
                      const pct = totalVotes > 0 ? Math.round((alt.votes.length / totalVotes) * 100) : 0;
                      return (
                        <button
                          key={alt.id}
                          type="button"
                          disabled={poll.status === 'closed'}
                          onClick={() =>
                            callAction(
                              'cast_vote',
                              { pollId: poll.id, alternativeId: alt.id },
                              isAr ? 'تم تسجيل صوتك!' : 'Vote recorded!'
                            )
                          }
                          className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-xs text-start min-h-[42px] ${
                            voted
                              ? 'border-emerald-500/60 bg-emerald-950/30 text-emerald-200'
                              : 'border-slate-800 bg-slate-950/60 text-slate-200'
                          }`}
                        >
                          <span>
                            {voted ? '✅ ' : ''}
                            {alt.text}
                          </span>
                          <span className="font-mono text-[11px] text-indigo-300">
                            {alt.votes.length} ({pct}%)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      );
    }

    if (tabToRender === 'events') {
      return (
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {isAr ? `الفعاليات (${events.length})` : `Community Events (${events.length})`}
          </h2>
          {events.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد فعاليات قادمة.' : 'No upcoming events scheduled.'}
            </div>
          ) : (
            events.map((evt) => {
              const going = evt.rsvps.some((r) => r.userId === authUser?.id);
              return (
                <div key={evt.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2">
                  <h3 className="text-xs font-bold text-white">{evt.title}</h3>
                  <p className="text-[11px] text-slate-400">
                    {new Date(evt.date).toLocaleString()} · {evt.location} · {evt.rsvps.length} RSVPs
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      callAction(
                        'rsvp_event',
                        { eventId: evt.id, status: going ? 'not_going' : 'going' },
                        going ? (isAr ? 'تم إلغاء التسجيل' : 'RSVP removed') : isAr ? 'تم تأكيد الحضور!' : 'RSVP confirmed!'
                      )
                    }
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] ${
                      going ? 'border border-rose-700/60 bg-rose-950/40 text-rose-300' : 'bg-indigo-600 text-white'
                    }`}
                  >
                    {going ? (isAr ? 'إلغاء الحضور' : 'Cancel RSVP') : isAr ? 'تأكيد الحضور' : 'RSVP Now'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      );
    }

    if (tabToRender === 'play') {
      const checkedIn = Boolean(experienceState?.myCheckInToday);
      const streak = experienceState?.myStreakCount || 0;
      const qotd = experienceState?.qotd || null;
      const challenges = experienceState?.challenges || [];
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Sparkles className="h-4 w-4 text-amber-400" />
                <span>{isAr ? 'تسجيل الحضور اليومي' : 'Daily Check-In'}</span>
              </div>
              <span className="text-[11px] font-mono text-amber-300">
                🔥 {streak} {isAr ? 'يوم' : 'streak'}
              </span>
            </div>
            {!activeCommunity ? (
              <p className="text-xs text-slate-400">
                {isAr ? 'انضم إلى مجتمع لتفعيل التحديات والحضور اليومي.' : 'Join a community to use Check-In, QOTD & Challenges.'}
              </p>
            ) : (
              <button
                type="button"
                disabled={checkedIn}
                onClick={() =>
                  callAction(
                    'experience_check_in',
                    { communityId: activeCommunity.id },
                    isAr ? 'تم تسجيل حضورك اليومي!' : 'Checked in for today!'
                  )
                }
                className={`w-full rounded-lg px-3.5 py-2.5 text-xs font-semibold min-h-[42px] ${
                  checkedIn ? 'bg-emerald-950/50 border border-emerald-700/50 text-emerald-300' : 'bg-indigo-600 text-white'
                }`}
              >
                {checkedIn
                  ? isAr ? '✅ تم تسجيل الحضور اليوم' : '✅ Checked in Today'
                  : isAr ? 'سجّل حضورك اليوم' : 'Check In Now'}
              </button>
            )}
          </div>

          {activeCommunity && qotd && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-white">{isAr ? 'سؤال اليوم (QOTD)' : 'Question of the Day'}</div>
              <p className="text-xs text-slate-300">
                {isAr && qotd.prompt.promptAr ? qotd.prompt.promptAr : qotd.prompt.prompt}
              </p>
              <div className="flex gap-2">
                <input
                  value={qotdDraft}
                  onChange={(e) => setQotdDraft(e.target.value)}
                  placeholder={isAr ? 'اكتب إجابتك...' : 'Write your answer...'}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!qotdDraft.trim()) return;
                    const ok = await callAction(
                      'experience_submit_qotd',
                      { communityId: activeCommunity.id, answer: qotdDraft.trim() },
                      isAr ? 'تم حفظ إجابتك!' : 'QOTD answer saved!'
                    );
                    if (ok) setQotdDraft('');
                  }}
                  className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
                >
                  {isAr ? 'إرسال' : 'Post'}
                </button>
              </div>
              {qotd.myResponse && (
                <div className="text-[11px] text-emerald-300">
                  {isAr ? `إجابتك: "${qotd.myResponse.answer}"` : `Your answer: "${qotd.myResponse.answer}"`}
                </div>
              )}
            </div>
          )}

          {activeCommunity && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Trophy className="h-4 w-4 text-amber-400" />
                <span>{isAr ? `التحديات النشطة (${challenges.length})` : `Active Challenges (${challenges.length})`}</span>
              </div>
              {challenges.length === 0 ? (
                <p className="text-xs text-slate-400">
                  {isAr ? 'لا توجد تحديات نشطة حالياً.' : 'No active challenges right now.'}
                </p>
              ) : (
                challenges.map((item) => {
                  const ch = item.challenge;
                  const pct = Math.min(100, item.progressPct || 0);
                  return (
                    <div key={ch.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white">{isAr && ch.titleAr ? ch.titleAr : ch.title}</span>
                        <span className="font-mono text-amber-300">{pct}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-amber-400" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono text-slate-400">
                          {item.currentProgress || 0}/{ch.targetCount}
                        </span>
                        <Link href={`/challenge/${encodeURIComponent(ch.id)}`} className="text-sky-400 hover:underline">
                          {isAr ? 'مشاركة التحدي' : 'Share Challenge'}
                        </Link>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      );
    }

    if (tabToRender === 'me') {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const passportLink = authUser ? `${origin}/p/${encodeURIComponent(authUser.id)}` : '';
      return (
        <div className="space-y-4">
          {authUser && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <Award className="h-4 w-4 text-emerald-400" />
                  <span>{authUser.passport?.displayName || authUser.name}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <Link href={`/p/${authUser.id}`} className="text-sky-400 hover:underline">
                    {isAr ? 'الجواز' : 'Passport'}
                  </Link>
                  <Link href={`/achievement/${authUser.id}`} className="text-amber-300 hover:underline">
                    {isAr ? 'الإنجازات' : 'Card'}
                  </Link>
                  <Link href={`/recap/${authUser.id}`} className="text-emerald-300 hover:underline">
                    {isAr ? 'الملخص' : 'Recap'}
                  </Link>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400 border-t border-slate-800/80 pt-2">
                <Link href="/privacy" className="hover:text-emerald-300">{isAr ? 'الخصوصية' : 'Privacy'}</Link>
                <Link href="/terms" className="hover:text-indigo-300">{isAr ? 'الشروط' : 'Terms'}</Link>
                <Link href="/support" className="hover:text-sky-300">{isAr ? 'بلاغ خطأ / دعم' : 'Support / Bug'}</Link>
                <a href={buildSupportMailto('Community OS Mini App Support')} className="font-mono text-indigo-300 hover:underline">
                  {COMPANY_SUPPORT_EMAIL}
                </a>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard?.writeText(passportLink);
                      setFeedback({ type: 'success', text: isAr ? 'تم نسخ رابط جواز السفر!' : 'Passport link copied!' });
                    } catch {
                      setFeedback({ type: 'error', text: isAr ? 'تعذّر النسخ.' : 'Copy failed.' });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-[11px] font-semibold text-white min-h-[38px]"
                >
                  <Share2 className="h-3.5 w-3.5 text-sky-400" />
                  <span>{isAr ? 'نسخ رابط جوازي' : 'Copy Passport Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await fetch('/api/referrals', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ targetType: 'platform', targetId: 'platform' })
                      });
                      const json = (await res.json()) as any;
                      if (json.success && json.data?.shareUrl) {
                        setMiniRefUrl(json.data.shareUrl);
                        await navigator.clipboard?.writeText(json.data.shareUrl).catch(() => {});
                        setFeedback({ type: 'success', text: isAr ? 'تم إنشاء رابط الإحالة ونسخه!' : 'Referral link copied!' });
                      }
                    } catch {
                      setFeedback({ type: 'error', text: isAr ? 'تعذّر إنشاء الرابط.' : 'Could not create link.' });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-[11px] font-semibold text-white min-h-[38px]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{isAr ? 'رابط دعوة مجاني' : 'Free Referral Link'}</span>
                </button>
              </div>
              {miniRefUrl && (
                <div className="text-[10px] font-mono text-slate-400 break-all rounded bg-slate-950 border border-slate-800 p-2">
                  {miniRefUrl}
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Target className="h-4 w-4 text-indigo-400" />
              <span>{isAr ? `أهدافي الشخصية (${personalGoals.length})` : `Personal Goals (${personalGoals.length})`}</span>
            </div>
            <div className="flex gap-2">
              <input
                value={quickGoalTitle}
                onChange={(e) => setQuickGoalTitle(e.target.value)}
                placeholder={isAr ? 'أضف هدفاً سريعاً...' : 'Add a personal goal...'}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!quickGoalTitle.trim()) return;
                  const ok = await callAction(
                    'create_personal_goal',
                    { title: quickGoalTitle.trim() },
                    isAr ? 'تمت إضافة الهدف!' : 'Goal added!'
                  );
                  if (ok) setQuickGoalTitle('');
                }}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
              >
                {isAr ? 'إضافة' : 'Add'}
              </button>
            </div>
            {personalGoals.length === 0 ? (
              <p className="text-xs text-slate-400">
                {isAr ? 'لا توجد أهداف شخصية بعد.' : 'No personal goals yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {personalGoals.slice(0, 6).map((g) => (
                  <div key={g.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">{g.title}</span>
                      <span className="font-mono text-indigo-300">{g.progressPct}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-indigo-500" style={{ width: `${g.progressPct}%` }} />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        callAction(
                          'update_personal_goal',
                          { goalId: g.id, status: g.status === 'completed' ? 'active' : 'completed' },
                          g.status === 'completed'
                            ? isAr ? 'تمت إعادة فتح الهدف.' : 'Goal reopened.'
                            : isAr ? 'أحسنت! تم الإنجاز.' : 'Goal completed!'
                        )
                      }
                      className="text-[11px] font-semibold text-emerald-300"
                    >
                      {g.status === 'completed'
                        ? isAr ? 'إعادة فتح' : 'Reopen'
                        : isAr ? 'تحديد كمكتمل' : 'Mark Completed'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Outcome Portfolio (Honest Personal Entry vs Verified) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Award className="h-4 w-4 text-amber-400" />
              <span>
                {isAr
                  ? `محفظة الإنجازات (${portfolioItems.filter((p) => p.userId === authUser?.id).length})`
                  : `Outcome Portfolio (${portfolioItems.filter((p) => p.userId === authUser?.id).length})`}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                value={quickPfTitle}
                onChange={(e) => setQuickPfTitle(e.target.value)}
                placeholder={isAr ? 'أضف إنجازاً شخصياً...' : 'Add personal portfolio entry...'}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!quickPfTitle.trim()) return;
                  const ok = await callAction(
                    'create_portfolio_item',
                    { title: quickPfTitle.trim(), category: 'project', isPublic: true },
                    isAr ? 'تمت إضافة العنصر (Personal Entry).' : 'Added as Personal Entry.'
                  );
                  if (ok) setQuickPfTitle('');
                }}
                className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
              >
                {isAr ? 'إضافة' : 'Add'}
              </button>
            </div>
            <div className="space-y-2">
              {portfolioItems
                .filter((p) => p.userId === authUser?.id)
                .slice(0, 6)
                .map((p) => (
                  <div key={p.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{p.title}</div>
                      <div className={`text-[10px] font-mono ${p.verificationStatus === 'verified' ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {p.verificationStatus === 'verified' ? (isAr ? 'موثق' : 'Verified') : (isAr ? 'إدخال شخصي' : 'Personal Entry')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          callAction(
                            'update_portfolio_item',
                            { itemId: p.id, isPublic: !p.isPublic },
                            p.isPublic ? (isAr ? 'تم إخفاء العنصر.' : 'Hidden.') : (isAr ? 'تم جعله عاماً.' : 'Made public.')
                          )
                        }
                        className="text-[10px] text-sky-400"
                      >
                        {p.isPublic ? (isAr ? 'عام' : 'Public') : (isAr ? 'خاص' : 'Private')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          callAction('delete_portfolio_item', { itemId: p.id }, isAr ? 'تم الحذف.' : 'Deleted.')
                        }
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* Saved Opportunities */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Bookmark className="h-4 w-4 text-pink-400" />
              <span>{isAr ? `المحفوظات (${savedItems.length})` : `Saved Opportunities (${savedItems.length})`}</span>
            </div>
            {savedItems.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                {isAr ? 'لا توجد عناصر محفوظة حالياً.' : 'No bookmarked opportunities yet.'}
              </p>
            ) : (
              <div className="space-y-1.5">
                {savedItems.slice(0, 6).map((s) => (
                  <div key={s.id} className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-slate-200 truncate">{s.title}</div>
                      <div className="text-[10px] font-mono text-slate-500 uppercase">{s.itemType}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => callAction('unsave_opportunity', { savedId: s.id }, isAr ? 'تمت الإزالة.' : 'Removed.')}
                      className="text-slate-500 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (tabToRender === 'owner') {
      if (!canReviewContributions || !activeCommunity) {
        return (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 text-center text-xs text-slate-400">
            {isAr
              ? 'أدوات المالك متاحة فقط لمالكي المجتمع والمشرفين والمراجعين.'
              : 'Owner Tools are restricted to community owners, admins, and moderators.'}
          </div>
        );
      }
      const verifiedMembersCount = memberships.filter(
        (m) => m.communityId === activeCommunity.id && (!m.status || m.status === 'verified')
      ).length;
      const pendingList = contributions.filter((c) => c.reviewStatus === 'pending');
      const tgCfg = activeCommunity.telegramConfig;
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
              <span>{isAr ? `أدوات المالك — ${activeCommunity.name}` : `Owner Tools — ${activeCommunity.name}`}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                <div className="text-sm font-bold text-white">{verifiedMembersCount}</div>
                <div className="text-[10px] text-slate-400">{isAr ? 'أعضاء' : 'Members'}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                <div className="text-sm font-bold text-amber-300">{requests.filter((r) => r.status === 'open').length}</div>
                <div className="text-[10px] text-slate-400">{isAr ? 'طلبات' : 'Requests'}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                <div className="text-sm font-bold text-emerald-300">{pendingList.length}</div>
                <div className="text-[10px] text-slate-400">{isAr ? 'بانتظار المراجعة' : 'Pending'}</div>
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-[11px] text-slate-300 space-y-1">
              <div className="font-semibold text-white">
                {tgCfg?.botIsAdmin
                  ? isAr
                    ? '✅ Verified Membership Mode (البوت مشرف)'
                    : '✅ Verified Membership Mode (Bot is Admin)'
                  : isAr
                    ? 'ℹ️ Basic Connection Mode (وضع الخصوصية الأساسي)'
                    : 'ℹ️ Basic Connection Mode (Privacy Mode)'}
              </div>
              <p className="text-[10px] text-slate-400">
                {isAr
                  ? 'لا نخزن محادثات الأعضاء العادية؛ نعالج الأوامر الصريحة وتفاعلات الـ Mini App وأحداث العضوية الرسمية فقط.'
                  : 'Casual group chatter is never stored; only explicit commands, Mini App actions, and official membership events are processed.'}
              </p>
              {(tgCfg?.missingPermissions || []).length > 0 && (
                <div className="text-[10px] text-amber-300 font-mono">
                  {isAr ? 'صلاحيات ناقصة: ' : 'Missing: '}
                  {(tgCfg?.missingPermissions || []).join(', ')}
                </div>
              )}
            </div>
          </div>

          {/* Pending Contributions Review Queue */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <FileCheck2 className="h-4 w-4 text-emerald-400" />
              <span>{isAr ? `مراجعة المساهمات (${pendingList.length})` : `Contribution Review Queue (${pendingList.length})`}</span>
            </div>
            {pendingList.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                {isAr ? 'لا توجد مساهمات معلقة حالياً.' : 'No pending contributions waiting for review.'}
              </p>
            ) : (
              <div className="space-y-2">
                {pendingList.slice(0, 6).map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 space-y-2">
                    <div className="text-xs font-semibold text-white">{c.title}</div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          callAction(
                            'review_contribution',
                            { communityId: activeCommunity.id, contributionId: c.id, decision: 'verified', note: 'Verified via Mini App Owner Tools' },
                            isAr ? 'تم توثيق المساهمة!' : 'Contribution verified!'
                          )
                        }
                        className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-[11px] font-semibold text-white"
                      >
                        {isAr ? '✅ توثيق' : '✅ Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          callAction(
                            'review_contribution',
                            { communityId: activeCommunity.id, contributionId: c.id, decision: 'rejected', note: 'Rejected via Mini App Owner Tools' },
                            isAr ? 'تم رفض المساهمة.' : 'Contribution rejected.'
                          )
                        }
                        className="flex-1 rounded-lg bg-rose-600/80 py-1.5 text-[11px] font-semibold text-white"
                      >
                        {isAr ? '❌ رفض' : '❌ Reject'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Broadcast Announcement */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Megaphone className="h-4 w-4 text-sky-400" />
              <span>{isAr ? 'نشر إعلان سريع' : 'Broadcast Announcement'}</span>
            </div>
            <textarea
              value={quickAnnounceText}
              onChange={(e) => setQuickAnnounceText(e.target.value)}
              rows={2}
              placeholder={isAr ? 'اكتب نص الإعلان...' : 'Write an announcement for your community...'}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="button"
              onClick={async () => {
                if (quickAnnounceText.trim().length < 4) return;
                const ok = await callAction(
                  'create_announcement',
                  {
                    communityId: activeCommunity.id,
                    title: quickAnnounceText.trim().slice(0, 64),
                    message: quickAnnounceText.trim(),
                    category: 'update',
                    channels: { inApp: true, telegram: true, discord: false }
                  },
                  isAr ? 'تم نشر الإعلان!' : 'Announcement published!'
                );
                if (ok) setQuickAnnounceText('');
              }}
              className="w-full rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white"
            >
              {isAr ? 'نشر الإعلان الآن' : 'Publish Announcement'}
            </button>
          </div>
        </div>
      );
    }

    // Inbox, Commitments & Passport
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Handshake className="h-4 w-4 text-indigo-400" />
            <span>{isAr ? `الالتزامات (${commitments.length})` : `PromiseGraph Commitments (${commitments.length})`}</span>
          </div>
          {commitments.length === 0 ? (
            <p className="text-xs text-slate-400">{isAr ? 'لا توجد التزامات.' : 'No commitments logged yet.'}</p>
          ) : (
            commitments.slice(0, 5).map((com) => (
              <div key={com.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-white font-medium">{com.agreedWhat}</span>
                  <span className="font-mono text-indigo-300">{com.status}</span>
                </div>
                {com.status === 'active' &&
                  (com.committedById === authUser?.id || com.expectingDeliveryId === authUser?.id) && (
                    <button
                      type="button"
                      onClick={() =>
                        callAction(
                          'update_commitment_status',
                          { commitmentId: com.id, status: 'fulfilled' },
                          isAr ? 'تم تأكيد تنفيذ الالتزام!' : 'Commitment marked fulfilled!'
                        )
                      }
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white min-h-[36px]"
                    >
                      {isAr ? 'تأكيد التنفيذ' : 'Mark Fulfilled'}
                    </button>
                  )}
              </div>
            ))
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Bell className="h-4 w-4 text-sky-400" />
            <span>{isAr ? 'الإشعارات' : 'Notifications'}</span>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400">{isAr ? 'لا توجد إشعارات.' : 'Inbox is empty.'}</p>
          ) : (
            notifications.slice(0, 8).map((n) => (
              <div
                key={n.id}
                onClick={() =>
                  !n.read &&
                  callAction('mark_notification_read', { notificationId: n.id }, isAr ? 'تمت القراءة' : 'Marked read')
                }
                className={`rounded-lg border p-2.5 text-xs cursor-pointer ${
                  n.read ? 'border-slate-800 bg-slate-950/40 text-slate-400' : 'border-sky-700/50 bg-sky-950/20 text-white'
                }`}
              >
                <div className="font-semibold">{n.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{n.message}</div>
              </div>
            ))
          )}
        </div>

        {authUser && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Award className="h-4 w-4 text-emerald-400" />
                <span>{isAr ? 'جواز العضو' : 'Member Passport'}</span>
              </div>
              <Link href={`/p/${authUser.id}`} className="text-[11px] text-sky-400 hover:underline">
                {isAr ? 'عرض الجواز الكامل' : 'Full Passport'}
              </Link>
            </div>
            <div className="text-xs text-slate-300 leading-relaxed">
              {(authUser.passport?.skills || []).length > 0
                ? authUser.passport.skills
                    .map((sk) => `${sk.verified ? '✅ ' : ''}${sk.name}`)
                    .join(' · ')
                : isAr
                ? 'لا توجد مهارات مسجلة بعد.'
                : 'No skills listed yet.'}
            </div>
          </div>
        )}
      </div>
    );
  };

  const navItems = [
    { id: 'agent' as const, icon: Bot, label: isAr ? 'البوت' : 'Agent' },
    { id: 'rooms' as const, icon: Vote, label: isAr ? 'غرف' : 'Rooms' },
    { id: 'requests' as const, icon: HandHelping, label: isAr ? 'طلبات' : 'Requests' },
    { id: 'tasks' as const, icon: ClipboardCheck, label: isAr ? 'مهام' : 'Tasks' },
    {
      id: 'contributions' as const,
      icon: FileCheck2,
      label: isAr
        ? `مساهمات${pendingContribsCount && canReviewContributions ? ` (${pendingContribsCount})` : ''}`
        : `Work${pendingContribsCount && canReviewContributions ? ` (${pendingContribsCount})` : ''}`
    },
    { id: 'polls' as const, icon: Vote, label: isAr ? 'تصويت' : 'Polls' },
    { id: 'events' as const, icon: Calendar, label: isAr ? 'فعاليات' : 'Events' },
    { id: 'play' as const, icon: Trophy, label: isAr ? 'تحديات' : 'Play' },
    { id: 'me' as const, icon: UserIcon, label: isAr ? 'أهدافي' : 'Me' },
    ...(canReviewContributions ? [{ id: 'owner' as const, icon: ShieldCheck, label: isAr ? 'إدارة' : 'Owner' }] : []),
    {
      id: 'inbox' as const,
      icon: Bell,
      label: isAr ? `خاص${unreadNotifs ? ` (${unreadNotifs})` : ''}` : `Inbox${unreadNotifs ? ` (${unreadNotifs})` : ''}`
    }
  ];

  const desktopSecondaryTab: Exclude<MiniTab, 'agent'> = activeTab === 'agent' ? 'requests' : activeTab;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100 pb-20 lg:pb-8">
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onLoad={bootMiniApp} />

      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {activeCommunity ? activeCommunity.name : 'Community OS'}
            </div>
            {authUser && (
              <div className="text-[11px] text-slate-400 truncate">
                {authUser.name}
                {formatSocialHandle(authUser.identities?.telegramUsername)
                  ? ` · ${formatSocialHandle(authUser.identities?.telegramUsername)}`
                  : ''}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {communities.length > 1 && authUser && (
            <select
              aria-label={isAr ? 'اختر المجتمع' : 'Select community'}
              value={selectedCommId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedCommId(nextId);
                loadWorkspace(nextId);
                loadAgentGreeting(nextId, lang, true);
              }}
              className="hidden sm:block rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-white max-w-[220px]"
            >
              {communities.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatCommunityOptionLabel(c)}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              const nextLang: Language = lang === 'en' ? 'ar' : 'en';
              setLang(nextLang);
              if (authUser) {
                loadAgentGreeting(selectedCommId, nextLang, true);
              }
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300 flex items-center gap-1 min-h-[36px]"
          >
            <Globe className="h-3.5 w-3.5 text-sky-400" />
            <span>{lang === 'en' ? 'العربية' : 'EN'}</span>
          </button>
          <button
            type="button"
            onClick={() => loadWorkspace(selectedCommId)}
            disabled={isRefreshing}
            className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 min-h-[36px] min-w-[36px] flex items-center justify-center"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-3.5 space-y-3.5">
        {isBooting ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400 max-w-xl mx-auto">
            {isAr ? 'جاري التحقق من جلسة تيليغرام...' : 'Verifying Telegram Mini App cryptographic session...'}
          </div>
        ) : !authUser ? (
          <div className="rounded-xl border border-amber-800/50 bg-slate-900/60 p-6 text-center space-y-3 max-w-xl mx-auto">
            <Lock className="h-8 w-8 text-amber-400 mx-auto" />
            <h1 className="text-base font-bold text-white">
              {isAr ? 'افتح التطبيق من داخل تيليغرام' : 'Open Inside Telegram App'}
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              {authError ||
                (isAr
                  ? 'يتحقق التطبيق المصغر تشفيرياً من توقيع Telegram initData تلقائياً عند فتحه عبر البوت، أو بعد تسجيل الدخول في المنصة.'
                  : 'This Telegram Mini App verifies your cryptographic Telegram initData signature automatically when opened from the bot, or using an active browser session.')}
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-500 min-h-[42px]"
            >
              <span>{isAr ? 'الانتقال لتسجيل الدخول' : 'Open Community OS Sign-In'}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <>
            {communities.length === 0 && (
              <div className="rounded-xl border border-sky-500/35 bg-slate-900/60 p-5 text-center space-y-3 max-w-xl mx-auto">
                <Send className="h-7 w-7 text-sky-400 mx-auto" />
                <h2 className="text-sm font-bold text-white">
                  {isAr ? 'اختر مجموعة تيليغرام للانضمام أو الربط' : 'Choose a Telegram Group to Join or Connect'}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {isAr
                    ? 'لم تنضم إلى أي مجتمع موثق بعد. اضغط الزر أدناه لاختيار مجموعتك رسمياً عبر تيليغرام وسيتم التحقق من عضويتك تلقائياً دون كتابة أكواد.'
                    : 'You have no verified communities yet. Tap below to pick your Telegram group natively — we verify your membership automatically without codes.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isLaunchingPicker}
                    onClick={() => handleNativeTelegramChatPicker('member')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#229ED9] hover:bg-[#1e8ec3] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 min-h-[42px]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{isAr ? 'اختر مجموعة تيليغرام' : 'Choose Telegram Group'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLaunchingPicker}
                    onClick={() => handleNativeTelegramChatPicker('owner')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 px-4 py-2 text-xs font-semibold text-emerald-200 disabled:opacity-50 min-h-[42px]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isAr ? 'ربط مجموعتي (كمشرف)' : 'Connect My Group (Owner)'}</span>
                  </button>
                </div>
              </div>
            )}

            {needsCommunityChoice && communities.length > 1 && (
              <div className="rounded-xl border border-indigo-500/40 bg-slate-900/70 p-4 space-y-3 max-w-2xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      {isAr ? `اختر المجتمع الذي تريد فتحه (${communities.length})` : `Choose a Community to Open (${communities.length})`}
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      {isAr ? 'أنت عضو في عدة مجتمعات — لا نختار مجتمعاً افتراضياً نيابة عنك.' : 'You belong to multiple verified communities — pick which one to open.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isLaunchingPicker}
                    onClick={() => handleNativeTelegramChatPicker('member')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200"
                  >
                    <Send className="h-3 w-3" />
                    <span>{isAr ? 'اختيار مجموعة أخرى' : 'Choose Another Group'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {communities.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedCommId(c.id);
                        setNeedsCommunityChoice(false);
                        loadWorkspace(c.id);
                        loadAgentGreeting(c.id, lang, true);
                      }}
                      className="text-start rounded-lg border border-slate-700 hover:border-sky-500 bg-slate-950/70 p-3 space-y-1 transition-colors"
                    >
                      <div className="text-xs font-bold text-white truncate">{c.name}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {c.telegramConfig?.connected ? `TG: ${c.telegramConfig.groupTitle || 'Connected'}` : ''}
                        {c.telegramConfig?.connected && c.discordConfig?.connected ? ' · ' : ''}
                        {c.discordConfig?.connected ? `DC: ${c.discordConfig.serverName || 'Connected'}` : ''}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {communities.length > 0 && !needsCommunityChoice && (
              <div className="flex flex-wrap items-center gap-2">
                {communities.length > 1 && (
                  <select
                    value={selectedCommId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedCommId(nextId);
                      setNeedsCommunityChoice(false);
                      loadWorkspace(nextId);
                      loadAgentGreeting(nextId, lang, true);
                    }}
                    className="sm:hidden flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white min-h-[42px]"
                  >
                    {communities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {formatCommunityOptionLabel(c)}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={isLaunchingPicker}
                  onClick={() => handleNativeTelegramChatPicker('member')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-2 text-[11px] font-semibold text-sky-200 min-h-[38px]"
                >
                  <Send className="h-3 w-3" />
                  <span>{isAr ? 'اختر مجموعة تيليغرام' : 'Choose Telegram Group'}</span>
                </button>
              </div>
            )}

            {feedback && (
              <div
                className={`rounded-xl border p-3 text-xs flex items-center justify-between ${
                  feedback.type === 'success'
                    ? 'border-emerald-700/50 bg-emerald-950/40 text-emerald-200'
                    : 'border-rose-700/50 bg-rose-950/40 text-rose-200'
                }`}
              >
                <span>{feedback.text}</span>
                <button type="button" onClick={() => setFeedback(null)} className="px-2 py-1">
                  ✕
                </button>
              </div>
            )}

            {/* Mobile: single active view; Desktop (lg+): side-by-side Bot Agent + Workspace panel */}
            <div className="lg:grid lg:grid-cols-[1.15fr_0.85fr] lg:gap-4 lg:items-start">
              {/* Primary Bot Agent Stream */}
              <div className={activeTab === 'agent' ? 'block' : 'hidden lg:block'}>
                {renderBotAgentPanel()}
              </div>

              {/* Synced Live Community Workspace Tabs */}
              <div className={activeTab === 'agent' ? 'hidden lg:block' : 'block'}>
                <div className="hidden lg:grid lg:grid-cols-4 xl:grid-cols-8 gap-1 rounded-xl border border-slate-800 bg-slate-900/70 p-1 text-[11px] font-semibold mb-3">
                  {navItems
                    .filter((item) => item.id !== 'agent')
                    .map((item) => {
                      const Icon = item.icon;
                      const active = desktopSecondaryTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          className={`flex items-center justify-center gap-1 rounded-lg py-2 px-1 transition-colors min-h-[40px] ${
                            active ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                </div>
                {renderWorkspaceContent(activeTab === 'agent' ? desktopSecondaryTab : activeTab)}
              </div>
            </div>
          </>
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation */}
      {authUser && (
        <nav
          aria-label={isAr ? 'التنقل السريع' : 'Mini App Navigation'}
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800 bg-slate-950/95 backdrop-blur-md px-1 py-1"
        >
          <div className="flex overflow-x-auto gap-0.5 max-w-xl mx-auto no-scrollbar">
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 px-2.5 text-[10px] font-medium min-h-[48px] shrink-0 transition-colors ${
                    active ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
