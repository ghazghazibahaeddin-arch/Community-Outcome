'use client';

import React, { useEffect, useState } from 'react';
import {
  BillingWorkspace,
  PlanEntitlements,
  CommunitySubscription,
  Language,
  Community,
  PriceSource,
  WorkspaceSummary,
  BillingTargetSummary,
  PaymentHistoryItem,
  BillingInterval,
  BillingType
} from '@/lib/types';
import {
  ShieldCheck,
  Check,
  Sparkles,
  Users,
  ExternalLink,
  ArrowRight,
  TrendingUp,
  Share2,
  Copy,
  CheckCircle2,
  Clock,
  CreditCard,
  RefreshCw,
  Shield,
  AlertTriangle,
  Layers,
  PauseCircle,
  Bot,
  Send
} from 'lucide-react';
import { formatMoney, getCurrencyDecimals } from '@/lib/plans';
import { GrowthKitCard } from './GrowthKitCard';

interface PricingPlansSectionProps {
  community: Community;
  subscription?: CommunitySubscription;
  entitlements?: PlanEntitlements & {
    priceSource?: PriceSource;
    currentUsage: {
      membersCount: number;
      discordServersCount: number;
      telegramGroupsCount: number;
      communitiesCount?: number;
    };
  };
  billingWorkspace?: BillingWorkspace;
  workspaceSummary?: WorkspaceSummary;
  billingTargets?: BillingTargetSummary[];
  activeScopeKey?: string;
  onSelectTarget?: (communityId: string, scopeKey?: string) => void;
  ownedCommunities?: Community[];
  checkoutNotice?: 'pending' | 'success' | null;
  onDismissCheckoutNotice?: () => void;
  isOwner: boolean;
  lang: Language;
  onRefresh?: () => void;
  onOpenCreateCommunity?: () => void;
  onOpenPrivacy?: () => void;
  previewPassportUserId?: string;
  previewOutcomeId?: string;
}

export const PricingPlansSection: React.FC<PricingPlansSectionProps> = ({
  community,
  subscription,
  entitlements,
  billingWorkspace,
  workspaceSummary,
  billingTargets = [],
  activeScopeKey = '',
  onSelectTarget,
  ownedCommunities = [],
  checkoutNotice,
  onDismissCheckoutNotice,
  isOwner,
  lang,
  onRefresh,
  onOpenCreateCommunity,
  onOpenPrivacy,
  previewPassportUserId,
  previewOutcomeId
}) => {
  const isRtl = lang === 'ar';

  const [copiedLink, setCopiedLink] = useState(false);
  const [activeTab, setActiveTab] = useState<'plans' | 'growth'>('plans');
  const [isVerifyingBilling, setIsVerifyingBilling] = useState(false);
  const [isStartingCheckout, setIsStartingCheckout] = useState(false);
  const [isSavingMode, setIsSavingMode] = useState(false);
  const [isSavingConnections, setIsSavingConnections] = useState(false);
  const [isCancelingSub, setIsCancelingSub] = useState(false);
  const [showOrderSummary, setShowOrderSummary] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isLoadingScoped, setIsLoadingScoped] = useState(false);
  const [scopedLoadError, setScopedLoadError] = useState<string | null>(null);
  const [scopedRefreshNonce, setScopedRefreshNonce] = useState(0);
  const [billingStatusNote, setBillingStatusNote] = useState<string | null>(null);
  const [localSelection, setLocalSelection] = useState<{ communityId: string; scopeKey: string } | null>(null);
  const [scopedBillingData, setScopedBillingData] = useState<{
    matchKey: string;
    targets?: BillingTargetSummary[];
    subscription?: CommunitySubscription | null;
    entitlements?: PricingPlansSectionProps['entitlements'] | null;
    workspaceSummary?: WorkspaceSummary | null;
    paymentHistory?: PaymentHistoryItem[];
    connectionReady?: boolean;
    connectionReadyReason?: string | null;
  } | null>(null);

  // Strictly use authoritative server-provided billing targets; never fabricate TG/DC rows inheriting parent tier/MAM.
  const availableTargets = React.useMemo<BillingTargetSummary[]>(() => {
    if (scopedBillingData?.targets && scopedBillingData.targets.length > 0) return scopedBillingData.targets;
    if (billingTargets.length > 0) return billingTargets;
    return [];
  }, [scopedBillingData?.targets, billingTargets]);

  const selectedTarget = React.useMemo<BillingTargetSummary | null>(() => {
    if (activeScopeKey) {
      const fromActive = availableTargets.find((t) => t.scopeKey === activeScopeKey);
      if (fromActive) return fromActive;
    }
    if (localSelection) {
      const fromLocal = availableTargets.find(
        (t) => t.scopeKey === localSelection.scopeKey && t.communityId === localSelection.communityId
      );
      if (fromLocal) return fromLocal;
    }
    return (
      availableTargets.find((t) => t.communityId === community.id && t.platform !== 'community') ||
      availableTargets.find((t) => t.communityId === community.id) ||
      availableTargets[0] ||
      null
    );
  }, [activeScopeKey, localSelection, availableTargets, community.id]);

  const selectedCommId = selectedTarget?.communityId || localSelection?.communityId || community.id;
  const selectedScopeKey = selectedTarget?.scopeKey || localSelection?.scopeKey || activeScopeKey || `community:${community.id}`;
  const selectedMatchKey = `${selectedCommId}::${selectedScopeKey}`;

  // Never show stale data from a previously selected scope while the new scope is loading!
  const matchedScoped = scopedBillingData?.matchKey === selectedMatchKey ? scopedBillingData : null;
  const activeSubscription = matchedScoped?.subscription ?? undefined;
  const activeEntitlements = matchedScoped?.entitlements ?? undefined;
  const activeWorkspaceSummary = matchedScoped?.workspaceSummary ?? undefined;

  const activePaymentHistory: PaymentHistoryItem[] = matchedScoped?.paymentHistory || [];
  const connectionReady = matchedScoped ? matchedScoped.connectionReady !== false : false;
  const connectionReadyReason = matchedScoped?.connectionReadyReason || null;
  const effectiveWorkspace = activeWorkspaceSummary?.workspace;
  const effectiveTier =
    activeWorkspaceSummary?.effectiveTier ||
    (activeSubscription?.tier === 'pro' ? 'pro' : selectedTarget?.tier === 'pro' ? 'pro' : 'free');
  const isPro = effectiveTier === 'pro';
  const cancelAtPeriodEnd = Boolean(effectiveWorkspace?.cancelAtPeriodEnd ?? activeSubscription?.cancelAtPeriodEnd);
  const subStatus = activeSubscription?.status || effectiveWorkspace?.status || selectedTarget?.status || 'unknown';

  const formatLifecycleStatus = (status: string): { label: string; tone: string } => {
    switch (status) {
      case 'active':
        return { label: isRtl ? 'نشط' : 'Active', tone: 'text-emerald-200 border-emerald-500/40 bg-emerald-500/15' };
      case 'trialing':
        return { label: isRtl ? 'فترة تجريبية' : 'Trialing', tone: 'text-emerald-200 border-emerald-500/40 bg-emerald-500/15' };
      case 'draft':
        return { label: isRtl ? 'مسودة' : 'Draft', tone: 'text-slate-300 border-slate-700 bg-slate-800/70' };
      case 'pending_payment':
      case 'pending':
        return { label: isRtl ? 'بانتظار الدفع' : 'Pending Payment', tone: 'text-amber-200 border-amber-500/40 bg-amber-500/15' };
      case 'payment_verification':
        return { label: isRtl ? 'جاري التحقق من الدفع' : 'Payment Verification', tone: 'text-indigo-200 border-indigo-500/40 bg-indigo-500/15' };
      case 'past_due':
        return { label: isRtl ? 'دفعة متأخرة' : 'Past Due', tone: 'text-rose-200 border-rose-500/40 bg-rose-500/15' };
      case 'canceled':
      case 'cancellation_confirmed':
        return { label: isRtl ? 'تم تأكيد الإلغاء' : 'Cancellation Confirmed', tone: 'text-sky-200 border-sky-500/40 bg-sky-500/15' };
      case 'cancellation_requested':
        return { label: isRtl ? 'تم طلب الإلغاء' : 'Cancellation Requested', tone: 'text-amber-200 border-amber-500/40 bg-amber-500/15' };
      case 'provider_unavailable':
        return { label: isRtl ? 'المزود غير متاح مؤقتاً' : 'Provider Unavailable', tone: 'text-rose-200 border-rose-500/40 bg-rose-950/50' };
      case 'plan_unavailable':
        return { label: isRtl ? 'الخطة غير متاحة' : 'Plan Unavailable', tone: 'text-slate-300 border-slate-600 bg-slate-800/80' };
      case 'no_billable_target':
        return { label: isRtl ? 'لا توجد مساحة قابلة للفوترة' : 'No Billable Target', tone: 'text-slate-300 border-slate-600 bg-slate-800/80' };
      case 'expired':
        return { label: isRtl ? 'منتهي' : 'Expired', tone: 'text-slate-300 border-slate-600 bg-slate-800/80' };
      case 'suspended':
        return { label: isRtl ? 'معلّق' : 'Suspended', tone: 'text-rose-300 border-rose-500/40 bg-rose-950/60' };
      default:
        return { label: isRtl ? 'غير معروف' : 'Unknown', tone: 'text-slate-300 border-slate-700 bg-slate-800/70' };
    }
  };
  const effectiveBadgeKey =
    checkoutNotice === 'pending' && !isPro
      ? 'payment_verification'
      : cancelAtPeriodEnd && subStatus !== 'canceled' && activeSubscription?.cancelRequestedAt
        ? 'cancellation_requested'
        : availableTargets.length === 0
          ? 'no_billable_target'
          : subStatus;
  const statusBadge = formatLifecycleStatus(effectiveBadgeKey);

  const [livePricing, setLivePricing] = useState<{
    priceMonthlyUsd: number | null;
    currency: string;
    formattedPrice: string;
    billingInterval: BillingInterval;
    billingType: BillingType;
    priceSource: PriceSource;
    pricingStatus: 'ok' | 'unavailable';
    pricingError?: string;
    checkoutUrl: string;
  }>({
    priceMonthlyUsd: null,
    currency: entitlements?.currency || '',
    formattedPrice: isRtl ? 'جاري تحميل السعر...' : 'Loading price...',
    billingInterval: entitlements?.billingInterval || 'unknown',
    billingType: entitlements?.billingType || 'unknown',
    priceSource: entitlements?.priceSource || 'unavailable',
    pricingStatus: 'unavailable',
    checkoutUrl: ''
  });

  // Collect all owned Telegram groups & Discord servers for active connection switching
  const ownedTelegramGroups = React.useMemo(() => {
    const map = new Map<string, { id: string; title: string; communityName: string }>();
    const list = ownedCommunities.length > 0 ? ownedCommunities : [community];
    for (const c of list) {
      if (c.telegramConfig?.connected && c.telegramConfig.groupId && !map.has(c.telegramConfig.groupId)) {
        map.set(c.telegramConfig.groupId, {
          id: c.telegramConfig.groupId,
          title: c.telegramConfig.groupTitle || c.telegramConfig.groupId,
          communityName: c.name
        });
      }
      for (const g of c.connectedTelegramGroups || []) {
        if (g.groupId && g.status !== 'disconnected' && !map.has(g.groupId)) {
          map.set(g.groupId, {
            id: g.groupId,
            title: g.groupTitle || g.groupId,
            communityName: c.name
          });
        }
      }
    }
    return Array.from(map.values());
  }, [community, ownedCommunities]);

  const ownedDiscordServers = React.useMemo(() => {
    const map = new Map<string, { id: string; title: string; communityName: string }>();
    const list = ownedCommunities.length > 0 ? ownedCommunities : [community];
    for (const c of list) {
      if (c.discordConfig?.connected && c.discordConfig.serverId && !map.has(c.discordConfig.serverId)) {
        map.set(c.discordConfig.serverId, {
          id: c.discordConfig.serverId,
          title: c.discordConfig.serverName || c.discordConfig.serverId,
          communityName: c.name
        });
      }
      for (const s of c.connectedDiscordServers || []) {
        if (s.serverId && s.status !== 'disconnected' && !map.has(s.serverId)) {
          map.set(s.serverId, {
            id: s.serverId,
            title: s.serverName || s.serverId,
            communityName: c.name
          });
        }
      }
    }
    return Array.from(map.values());
  }, [community, ownedCommunities]);

  const defaultSelectedTgIds = React.useMemo(() => {
    const pausedTg = new Set(workspaceSummary?.pausedTelegramGroupIds || []);
    return ownedTelegramGroups.filter((g) => !pausedTg.has(g.id)).map((g) => g.id);
  }, [ownedTelegramGroups, workspaceSummary?.pausedTelegramGroupIds]);

  const defaultSelectedDcIds = React.useMemo(() => {
    const pausedDc = new Set(workspaceSummary?.pausedDiscordServerIds || []);
    return ownedDiscordServers.filter((s) => !pausedDc.has(s.id)).map((s) => s.id);
  }, [ownedDiscordServers, workspaceSummary?.pausedDiscordServerIds]);

  const [tgSelectionOverride, setTgSelectionOverride] = useState<string[] | null>(null);
  const [dcSelectionOverride, setDcSelectionOverride] = useState<string[] | null>(null);

  const selectedTgIds = tgSelectionOverride ?? defaultSelectedTgIds;
  const selectedDcIds = dcSelectionOverride ?? defaultSelectedDcIds;

  const applyPricingPayload = (pricing: any, checkout: any) => {
    if (!pricing) return;
    const isUnavailable = pricing.status === 'unavailable' || pricing.priceSource === 'unavailable';
    setLivePricing({
      priceMonthlyUsd: typeof pricing.priceMonthlyUsd === 'number' ? pricing.priceMonthlyUsd : null,
      currency: pricing.currency ? String(pricing.currency).toUpperCase() : '',
      formattedPrice: isUnavailable
        ? (isRtl ? 'السعر غير متاح مؤقتاً' : 'Price unavailable')
        : String(pricing.formattedPrice || ''),
      billingInterval: pricing.billingInterval || 'unknown',
      billingType: pricing.billingType || 'unknown',
      priceSource: pricing.priceSource || (isUnavailable ? 'unavailable' : 'fallback_unverified'),
      pricingStatus: isUnavailable ? 'unavailable' : 'ok',
      pricingError: pricing.error || undefined,
      checkoutUrl: isUnavailable ? '' : String(checkout?.checkoutUrl || checkout?.url || pricing.checkoutUrl || '')
    });
  };

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const targetMatchKey = `${selectedCommId}::${selectedScopeKey}`;
    setIsLoadingScoped(true);
    setScopedLoadError(null);
    const scopeParam = selectedScopeKey ? `&scopeKey=${encodeURIComponent(selectedScopeKey)}` : '';
    fetch(`/api/billing/subscription?communityId=${encodeURIComponent(selectedCommId)}${scopeParam}`, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal
    })
      .then(async (r) => {
        const data = await r.json().catch(() => null);
        if (!active) return;
        if (!r.ok || !data?.success) {
          setScopedLoadError(data?.error || `Failed to load billing state (HTTP ${r.status}).`);
          return;
        }
        setScopedBillingData({
          matchKey: targetMatchKey,
          targets: Array.isArray(data.targets) ? data.targets : undefined,
          subscription: data.subscription || null,
          entitlements: data.entitlements || null,
          workspaceSummary: data.workspaceSummary || null,
          paymentHistory: Array.isArray(data.paymentHistory) ? data.paymentHistory : [],
          connectionReady: data.connectionReady !== false,
          connectionReadyReason: data.connectionReadyReason || null
        });
        applyPricingPayload(data.pricing, data.checkout);
      })
      .catch((err: any) => {
        if (!active || err?.name === 'AbortError') return;
        setScopedLoadError(err?.message || 'Network error loading workspace billing data.');
      })
      .finally(() => {
        if (active) setIsLoadingScoped(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedCommId, selectedScopeKey, scopedRefreshNonce]);

  const membersUsed = activeWorkspaceSummary?.mamUsed ?? activeEntitlements?.currentUsage?.membersCount ?? selectedTarget?.mamUsed ?? 0;
  const membersMax = activeWorkspaceSummary?.mamLimit ?? activeEntitlements?.maxMonthlyActiveMembers ?? selectedTarget?.mamLimit ?? (isPro ? 1000 : 100);
  const discordUsed = activeWorkspaceSummary?.discordServersUsed ?? activeEntitlements?.currentUsage?.discordServersCount ?? 0;
  const discordMax = activeWorkspaceSummary?.discordServersLimit ?? activeEntitlements?.maxDiscordServers ?? 1;
  const telegramUsed = activeWorkspaceSummary?.telegramGroupsUsed ?? activeEntitlements?.currentUsage?.telegramGroupsCount ?? 0;
  const telegramMax = activeWorkspaceSummary?.telegramGroupsLimit ?? activeEntitlements?.maxTelegramGroups ?? 1;
  const communitiesUsed = activeWorkspaceSummary?.communitiesUsed ?? activeEntitlements?.currentUsage?.communitiesCount ?? ownedCommunities.length;
  const communitiesMax = activeWorkspaceSummary?.communitiesLimit ?? activeEntitlements?.maxCommunities ?? 1;

  const billingPeriodLabel =
    livePricing.billingType === 'one_time'
      ? isRtl ? 'دفعة واحدة' : 'One-time payment'
      : livePricing.billingInterval === 'year'
        ? isRtl ? 'سنوي (تجديد تلقائي قابل للإلغاء)' : 'Yearly (auto-renew, cancel anytime)'
        : livePricing.billingInterval === 'month'
          ? isRtl ? 'شهري (تجديد تلقائي قابل للإلغاء)' : 'Monthly (auto-renew, cancel anytime)'
          : isRtl ? 'دورة الفوترة غير محددة' : 'Billing cadence per Whop checkout';

  const proPriceLabel =
    livePricing.pricingStatus === 'unavailable'
      ? isRtl ? 'السعر غير متاح' : 'Price unavailable'
      : livePricing.priceSource === 'whop_live'
        ? livePricing.formattedPrice
        : `${livePricing.formattedPrice} (${isRtl ? 'غير موثق' : 'unverified'})`;

  const handleSelectScopeTarget = (target: BillingTargetSummary) => {
    setLocalSelection({ communityId: target.communityId, scopeKey: target.scopeKey });
    setBillingStatusNote(null);
    onSelectTarget?.(target.communityId, target.scopeKey);
  };

  const handleCopyInvite = async () => {
    if (typeof window === 'undefined') return;
    let inviteUrl = `${window.location.origin}/?communityId=${encodeURIComponent(selectedCommId)}`;
    try {
      const res = await fetch('/api/referrals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: selectedCommId, targetType: 'community' })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success && (json.shareUrl || json.referral?.code)) {
        inviteUrl = json.shareUrl || `${window.location.origin}/?ref=${encodeURIComponent(json.referral.code)}`;
      }
    } catch {
      // Fallback to direct community link if referral creation is unavailable
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      } else {
        setBillingStatusNote(`Share link: ${inviteUrl}`);
      }
    } catch {
      setBillingStatusNote(`Share link: ${inviteUrl}`);
    }
  };

  const handleVerifyBillingStatus = async () => {
    setIsVerifyingBilling(true);
    setBillingStatusNote(null);
    try {
      const scopeParam = selectedScopeKey ? `&scopeKey=${encodeURIComponent(selectedScopeKey)}` : '';
      const res = await fetch(`/api/billing/subscription?communityId=${encodeURIComponent(selectedCommId)}${scopeParam}`, {
        credentials: 'include',
        cache: 'no-store'
      });
      const data = await res.json();
      if (data.success && data.subscription) {
        setScopedBillingData({
          matchKey: `${selectedCommId}::${selectedScopeKey}`,
          targets: Array.isArray(data.targets) ? data.targets : undefined,
          subscription: data.subscription || null,
          entitlements: data.entitlements || null,
          workspaceSummary: data.workspaceSummary || null,
          paymentHistory: Array.isArray(data.paymentHistory) ? data.paymentHistory : [],
          connectionReady: data.connectionReady !== false,
          connectionReadyReason: data.connectionReadyReason || null
        });
        applyPricingPayload(data.pricing, data.checkout);
        const effectiveT = data.workspaceSummary?.effectiveTier || data.subscription.tier;
        const targetLabel = selectedTarget?.label || community.name;
        const tierLabel = effectiveT === 'pro' ? `Community Pro (${data.pricing?.formattedPrice || livePricing.formattedPrice})` : 'Free Starter ($0)';
        setBillingStatusNote(
          isRtl
            ? `تم التحقق من حالة الدفع لـ ${targetLabel}: الخطة الحالية ${tierLabel} (${formatLifecycleStatus(data.subscription.status).label}).`
            : `Verified live billing state for ${targetLabel}: ${tierLabel} (${formatLifecycleStatus(data.subscription.status).label}).`
        );
        onRefresh?.();
      } else {
        setBillingStatusNote(data.error || 'Could not verify subscription status.');
      }
    } catch (err: any) {
      setBillingStatusNote(err?.message || 'Network error checking billing status.');
    } finally {
      setIsVerifyingBilling(false);
    }
  };

  const handleOpenOrderSummary = () => {
    if (livePricing.pricingStatus === 'unavailable') {
      setBillingStatusNote(
        livePricing.pricingError ||
          (isRtl ? 'تسعير الخطة غير متاح حالياً من Whop.' : 'Live plan pricing is currently unavailable from Whop.')
      );
      return;
    }
    if (!connectionReady) {
      setBillingStatusNote(
        connectionReadyReason ||
          (isRtl
            ? 'يجب إتمام ربط والتحقق من المجموعة/الخادم قبل بدء الدفع.'
            : 'Complete and verify the group/server connection before starting checkout.')
      );
      return;
    }
    setBillingStatusNote(null);
    setShowOrderSummary(true);
  };

  const handleStartProCheckout = async () => {
    setIsStartingCheckout(true);
    setBillingStatusNote(null);
    try {
      const res = await fetch('/api/billing/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'create_checkout',
          communityId: selectedCommId,
          scopeKey: selectedScopeKey
        })
      });
      const data = await res.json();
      if (res.ok && data?.success && data.checkoutUrl) {
        setShowOrderSummary(false);
        window.location.assign(data.checkoutUrl);
        return;
      }
      setBillingStatusNote(data?.error || 'Could not start Whop checkout session.');
    } catch (err: any) {
      setBillingStatusNote(err?.message || 'Network error starting checkout.');
    } finally {
      setIsStartingCheckout(false);
    }
  };

  const handleCancelSubscription = async () => {
    setIsCancelingSub(true);
    setBillingStatusNote(null);
    try {
      const res = await fetch('/api/billing/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'cancel_subscription',
          communityId: selectedCommId,
          scopeKey: selectedScopeKey
        })
      });
      const data = await res.json().catch(() => ({}));
      if (data?.subscription || data?.workspaceSummary) {
        setScopedBillingData((prev) => ({
          matchKey: `${selectedCommId}::${selectedScopeKey}`,
          targets: prev?.targets,
          subscription: data.subscription || prev?.subscription || null,
          entitlements: prev?.entitlements || null,
          workspaceSummary: data.workspaceSummary || prev?.workspaceSummary || null,
          paymentHistory: Array.isArray(data.paymentHistory) ? data.paymentHistory : prev?.paymentHistory || [],
          connectionReady: prev?.connectionReady,
          connectionReadyReason: prev?.connectionReadyReason
        }));
      }
      if (res.ok && data?.success) {
        setShowCancelModal(false);
        setBillingStatusNote(
          data.message ||
            (isRtl
              ? 'تم إلغاء اشتراك مساحة العمل هذه فقط دون المساس بأي مساحة أخرى.'
              : 'Canceled this workspace subscription only without affecting any other workspace.')
        );
        onRefresh?.();
      } else {
        const outcomeNote =
          data?.cancelOutcome === 'no_api_key_pending_reconciliation'
            ? (isRtl
                ? 'تم تسجيل طلب الإلغاء محلياً فقط، ولم يتم إيقاف التجديد التلقائي في Whop لعدم ضبط مفتاح API. يُرجى الإلغاء من لوحة Whop.'
                : 'Cancellation requested locally, but auto-renewal has NOT been stopped on Whop (missing API key). Cancel in Whop Hub.')
            : data?.message || data?.error || (isRtl ? 'تعذّر تأكيد الإلغاء مع مزوّد الدفع.' : 'Could not confirm cancellation with payment provider.');
        setBillingStatusNote(outcomeNote);
      }
    } catch (err: any) {
      setBillingStatusNote(err?.message || 'Network error canceling subscription.');
    } finally {
      setIsCancelingSub(false);
    }
  };

  const handleToggleCommunityMode = async (mode: 'unified' | 'separate') => {
    setIsSavingMode(true);
    setBillingStatusNote(null);
    try {
      const res = await fetch('/api/billing/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'set_community_mode', communityMode: mode })
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        setBillingStatusNote(
          mode === 'unified'
            ? 'Workspace switched to Unified Community Mode.'
            : 'Workspace switched to Separate Communities Mode.'
        );
        onRefresh?.();
      } else {
        setBillingStatusNote(data?.error || 'Unable to update workspace community mode.');
      }
    } catch (err: any) {
      setBillingStatusNote(err?.message || 'Network error saving workspace mode.');
    } finally {
      setIsSavingMode(false);
    }
  };

  const handleSaveActiveConnections = async () => {
    setIsSavingConnections(true);
    setBillingStatusNote(null);
    try {
      const res = await fetch('/api/billing/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'select_active_connections',
          activeTelegramGroupIds: selectedTgIds,
          activeDiscordServerIds: selectedDcIds
        })
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        setTgSelectionOverride(null);
        setDcSelectionOverride(null);
        setBillingStatusNote('Updated active workspace Telegram & Discord connections.');
        onRefresh?.();
      } else {
        setBillingStatusNote(data?.error || 'Failed updating active connections.');
      }
    } catch (err: any) {
      setBillingStatusNote(err?.message || 'Network error updating connections.');
    } finally {
      setIsSavingConnections(false);
    }
  };

  const toggleActiveConnection = (platform: 'telegram' | 'discord', id: string) => {
    if (platform === 'telegram') {
      setTgSelectionOverride((prevOverride) => {
        const prev = prevOverride ?? defaultSelectedTgIds;
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        if (prev.length >= telegramMax) {
          const evictedId = prev[0];
          const evictedTitle = ownedTelegramGroups.find((g) => g.id === evictedId)?.title || evictedId;
          setBillingStatusNote(
            isRtl
              ? `تم بلوغ حد مجموعات تيلغرام (${telegramMax}). سيؤدي الحفظ إلى إيقاف «${evictedTitle}» مؤقتاً دون حذف بياناتها.`
              : `Telegram group cap (${telegramMax}) reached. Saving will pause "${evictedTitle}" without deleting its data.`
          );
          return [...prev.slice(1), id];
        }
        return [...prev, id];
      });
    } else {
      setDcSelectionOverride((prevOverride) => {
        const prev = prevOverride ?? defaultSelectedDcIds;
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        if (prev.length >= discordMax) {
          const evictedId = prev[0];
          const evictedTitle = ownedDiscordServers.find((s) => s.id === evictedId)?.title || evictedId;
          setBillingStatusNote(
            isRtl
              ? `تم بلوغ حد خوادم ديسكورد (${discordMax}). سيؤدي الحفظ إلى إيقاف «${evictedTitle}» مؤقتاً دون حذف بياناته.`
              : `Discord server cap (${discordMax}) reached. Saving will pause "${evictedTitle}" without deleting its data.`
          );
          return [...prev.slice(1), id];
        }
        return [...prev, id];
      });
    }
  };

  return (
    <div className="space-y-6" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Scoped Load Error / Stale Data Warning */}
      {scopedLoadError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-100 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {isRtl
                  ? 'تعذّر تحديث بيانات الفوترة (قد تكون البيانات المعروضة غير محدثة)'
                  : 'Unable to Refresh Billing Data (Displayed state may be stale)'}
              </div>
              <div className="text-rose-200/80 mt-0.5">{scopedLoadError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setScopedRefreshNonce((n) => n + 1)}
            className="shrink-0 rounded-lg border border-rose-500/40 bg-rose-900/40 px-3 py-1.5 text-[11px] font-bold text-rose-100 hover:bg-rose-800/50"
          >
            {isRtl ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {/* No Billable Target Explicit State */}
      {isOwner && !isLoadingScoped && !scopedLoadError && availableTargets.length === 0 && (
        <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-4 text-xs text-slate-300 flex items-start gap-2.5">
          <Layers className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-white">
              {isRtl ? 'لا توجد مساحة عمل قابلة للفوترة بعد' : 'No Billable Workspace Target Yet'}
            </div>
            <div className="text-slate-400 mt-0.5">
              {isRtl
                ? 'أنشئ مجتمعاً أو اربط مجموعة Telegram أو خادم Discord لتظهر تفاصيل الفوترة والاشتراك الخاصة به.'
                : 'Create a community or connect a Telegram group / Discord server to view its independent billing details.'}
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Billing Lifecycle Banners */}
      {checkoutNotice && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4 text-xs text-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Sparkles className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {checkoutNotice === 'success'
                  ? isRtl
                    ? 'تم إكمال الدفع عبر Whop — جاري التحقق من مزامنة Webhook'
                    : 'Whop Checkout Completed — Verifying Live Webhook Sync'
                  : isRtl
                    ? 'تمت العودة من صفحة الدفع في Whop'
                    : 'Returned from Whop Checkout'}
              </div>
              <div className="text-indigo-200/80 mt-0.5">
                {isRtl
                  ? 'إذا لم تظهر ترقية Pro خلال ثوانٍ، اضغط «تحديث الحالة» لتأكيد التفعيل الفوري عبر Webhook.'
                  : 'If your Pro upgrade does not appear within a few seconds, click Refresh Billing Status to confirm webhook activation.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleVerifyBillingStatus}
              disabled={isVerifyingBilling}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
            >
              {isRtl ? 'تحديث الحالة' : 'Refresh Status'}
            </button>
            {onDismissCheckoutNotice && (
              <button type="button" onClick={onDismissCheckoutNotice} className="text-slate-400 hover:text-white px-1.5">
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      {isOwner && subStatus === 'past_due' && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              {isRtl ? 'دفعة الاشتراك متأخرة عن السداد' : 'Subscription Payment Past Due'}
            </div>
            <div className="text-amber-200/80 mt-0.5">
              {isRtl
                ? 'حدّث وسيلة الدفع في Whop لمنع رجوع مساحة العمل تلقائياً إلى حدود الخطة المجانية.'
                : 'Update your payment method in Whop to prevent your workspace from reverting to Free Starter limits.'}
            </div>
          </div>
        </div>
      )}

      {isOwner && subStatus === 'canceled' && cancelAtPeriodEnd && isPro && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-4 text-xs text-sky-200 flex items-start gap-2.5">
          <Clock className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              {isRtl ? 'تم إلغاء التجديد — الوصول المدفوع سارٍ حتى نهاية الفترة' : 'Subscription Canceled — Paid-Through Access Active'}
            </div>
            <div className="text-sky-200/80 mt-0.5">
              {isRtl ? (
                <>
                  تبقى باقة Community Pro مفعلة حتى{' '}
                  <strong>
                    {effectiveWorkspace?.currentPeriodEnd
                      ? new Date(effectiveWorkspace.currentPeriodEnd).toLocaleDateString()
                      : 'نهاية الفترة الحالية'}
                  </strong>
                  ، وبعدها تعود مساحة العمل إلى الخطة المجانية بسلاسة دون حذف أي بيانات.
                </>
              ) : (
                <>
                  Community Pro remains active until{' '}
                  <strong>
                    {effectiveWorkspace?.currentPeriodEnd
                      ? new Date(effectiveWorkspace.currentPeriodEnd).toLocaleDateString()
                      : 'end of period'}
                  </strong>
                  , after which your workspace cleanly reverts to Free Starter without deleting any data.
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {isOwner && workspaceSummary?.mamLimitReached && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {isRtl
                  ? `تم الوصول إلى حد الأعضاء النشطين شهرياً (${membersUsed}/${membersMax})`
                  : `Workspace Monthly Active Members Cap Reached (${membersUsed}/${membersMax})`}
              </div>
              <div className="text-rose-200/80 mt-0.5">
                {isRtl
                  ? 'جميع البيانات محفوظة. يحتفظ الأعضاء الحاليون بوصولهم، ولا يمكن تفعيل أعضاء جدد حتى الشهر القادم أو الترقية إلى Community Pro (1,000 عضو شهرياً).'
                  : 'All data is preserved. Already-counted members keep access, while new uncounted members pause until next month or until you upgrade to Community Pro (1,000 MAM).'}
              </div>
            </div>
          </div>
          {!isPro && (
            <button
              type="button"
              disabled={isStartingCheckout || !connectionReady}
              onClick={handleOpenOrderSummary}
              className="shrink-0 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white transition-colors disabled:opacity-60"
            >
              {isRtl ? 'ترقية إلى Pro' : 'Upgrade to Pro'}
            </button>
          )}
        </div>
      )}

      {isOwner && workspaceSummary?.mamWarningReached && !workspaceSummary?.mamLimitReached && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              {isRtl
                ? `الاقتراب من حد الأعضاء النشطين شهرياً (${membersUsed}/${membersMax} · ${workspaceSummary.mamPercentage}%)`
                : `Approaching Monthly Active Members Limit (${membersUsed}/${membersMax} · ${workspaceSummary.mamPercentage}%)`}
            </div>
            <div className="text-amber-200/80 mt-0.5">
              {isRtl
                ? 'قم بالترقية إلى Community Pro لرفع السعة إلى 1,000 عضو نشط شهرياً عبر مساحة العمل.'
                : 'Upgrade to Community Pro to expand capacity to 1,000 Monthly Active Members across your workspace.'}
            </div>
          </div>
        </div>
      )}

      {isOwner && workspaceSummary?.overFreeCap?.any && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <PauseCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              {isRtl
                ? 'الاستخدام يتجاوز حدود الباقة المجانية (لم يتم حذف أي بيانات)'
                : 'Workspace Usage Exceeds Free Plan Caps (Zero Data Deleted)'}
            </div>
            <div className="text-amber-200/80 mt-0.5">
              {isRtl
                ? 'جميع المجتمعات والأعضاء والبيانات محفوظة بالكامل. أي مجموعات تيلغرام أو خوادم ديسكورد تتجاوز الحد (1) تبقى متوقفة مؤقتاً حتى إعادة تفعيل Pro أو اختيار الاتصال النشط أدناه.'
                : 'All communities, members, and historical data are preserved. Extra Telegram groups or Discord servers beyond 1 are paused until you re-activate Pro or switch which connection is active below.'}
            </div>
          </div>
        </div>
      )}

      {/* Per-Server & Per-Telegram-Group Pricing Scope Switcher (Owner Only) */}
      {isOwner && availableTargets.length > 0 && (
        <section className="rounded-2xl border border-indigo-500/30 bg-slate-900/60 p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-400" />
                <span>
                  {isRtl
                    ? 'استعرض استهلاك كل خادم ديسكورد أو مجموعة تيلغرام أو مجتمع'
                    : 'Inspect Discord Server, Telegram Group, or Community Usage'}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isRtl
                  ? 'كل مجموعة Telegram وكل خادم Discord هو مساحة عمل مستقلة باشتراكها وحصتها وسجل دفعاتها وتجديدها الخاص. اختيار مساحة هنا يعرض بياناتها فقط ولا يطلق عملية دفع.'
                  : 'Every Telegram group and Discord server is an independent Workspace with its own subscription, MAM quota, payment history, and renewal. Switching here never starts checkout or shares entitlements.'}
              </p>
            </div>
            <span className="text-[11px] font-mono text-indigo-300 shrink-0">
              {availableTargets.length} {isRtl ? 'مساحة عمل مستقلة' : 'Independent Workspaces'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {availableTargets.map((target) => {
              const isSelected = target.scopeKey === selectedScopeKey;
              const targetIsPro = target.tier === 'pro';
              const PlatformIcon =
                target.platform === 'discord' ? Bot : target.platform === 'telegram' ? Send : Layers;
              const platformLabel =
                target.platform === 'discord'
                  ? isRtl ? 'خادم Discord' : 'Discord Server'
                  : target.platform === 'telegram'
                    ? isRtl ? 'جروب Telegram' : 'Telegram Group'
                    : isRtl ? 'المجتمع' : 'Community';

              return (
                <button
                  key={target.scopeKey}
                  type="button"
                  onClick={() => handleSelectScopeTarget(target)}
                  className={`text-start rounded-xl border p-3.5 transition-all space-y-2 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-950/50 ring-1 ring-indigo-500/40'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <PlatformIcon
                        className={`h-4 w-4 shrink-0 ${
                          target.platform === 'discord'
                            ? 'text-[#9aa8ff]'
                            : target.platform === 'telegram'
                              ? 'text-[#5dc5f7]'
                              : 'text-emerald-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono uppercase text-slate-400 block">
                          {platformLabel}
                        </span>
                        <span className="text-xs font-bold text-white truncate block">{target.label}</span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-mono font-bold ${
                        targetIsPro
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {targetIsPro ? 'PRO' : 'FREE $0'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 border-t border-slate-800/80 pt-2">
                    <span className="truncate">{target.communityName}</span>
                    <span className="shrink-0 tabular-nums">
                      {target.mamUsed}/{target.mamLimit} MAM
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>{isRtl ? 'اشتراك مستقل لمساحة العمل' : 'Independent Workspace Subscription'}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400 font-medium">
                {isRtl ? 'الأعضاء مجاناً دائماً ($0) · المالك يرقّي كل مساحة على حدة' : 'Members Always Free ($0) · Per-Workspace Billing'}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {isRtl
                ? `الخطة المجانية ($0) + Community Pro (${proPriceLabel})`
                : `Free Starter ($0) & Community Pro (${proPriceLabel})`}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
              {isRtl
                ? `المساحة المحددة: ${selectedTarget?.label || community.name}. ترقية هذه المساحة تفعّل Pro عليها وحدها فقط ولا تنتقل إلى أي مجموعة تيليغرام أو خادم ديسكورد آخر.`
                : `Active workspace: ${selectedTarget?.label || community.name}. Upgrading activates Pro strictly for this workspace only and never affects other Telegram groups or Discord servers.`}
            </p>
          </div>

          {/* Current Scoped Target Status & Live Refresh */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 shrink-0 text-center space-y-2 sm:min-w-[260px]">
            <span className="text-[11px] font-mono text-slate-400 block truncate max-w-[240px] mx-auto">
              {selectedTarget ? `${selectedTarget.platform.toUpperCase()} · ${selectedTarget.label}` : community.name}
            </span>
            <div className="flex items-center justify-center gap-1.5">
              {isPro ? (
                <>
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <span className="text-base font-bold text-amber-300">Community Pro</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span className="text-base font-bold text-emerald-300">Free Starter</span>
                </>
              )}
            </div>
            <div className="flex items-center justify-center">
              <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-mono font-semibold ${statusBadge.tone}`}>
                {statusBadge.label}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              {isPro
                ? activeSubscription?.currentPeriodEnd || effectiveWorkspace?.currentPeriodEnd
                  ? `${cancelAtPeriodEnd ? (isRtl ? 'ينتهي' : 'Ends') : (isRtl ? 'يتجدد' : 'Renews')} ${new Date(activeSubscription?.currentPeriodEnd || effectiveWorkspace?.currentPeriodEnd || '').toLocaleDateString()}`
                  : billingPeriodLabel
                : isRtl ? '100 عضو نشط شهرياً لهذه المساحة' : '100 MAM for this workspace'}
            </div>
            {(() => {
              const paymentStatus =
                activeSubscription?.lastPaymentStatus ||
                effectiveWorkspace?.lastPaymentStatus ||
                (subStatus === 'past_due' ? 'failed' : isPro ? 'paid' : 'free');
              const histCurrency = String(
                activeSubscription?.paidCurrency || activeSubscription?.currency || effectiveWorkspace?.currency || ''
              )
                .trim()
                .toUpperCase();
              const formattedHistorical =
                typeof activeSubscription?.paidAmountMinorUnits === 'number' && histCurrency
                  ? formatMoney(
                      activeSubscription.paidAmountMinorUnits / Math.pow(10, getCurrencyDecimals(histCurrency)),
                      histCurrency
                    )
                  : typeof activeSubscription?.amountUsd === 'number'
                    ? `${activeSubscription.amountUsd.toFixed(2)}${histCurrency ? ` ${histCurrency}` : ''}`
                    : typeof effectiveWorkspace?.amountUsd === 'number'
                      ? `${effectiveWorkspace.amountUsd.toFixed(2)}${histCurrency ? ` ${histCurrency}` : ''}`
                      : isPro
                        ? (isRtl ? 'المبلغ التاريخي غير مسجّل' : 'Historical amount not recorded')
                        : '0.00';
              const payLabel =
                paymentStatus === 'paid'
                  ? isRtl ? 'مدفوع' : 'Paid'
                  : paymentStatus === 'failed'
                    ? isRtl ? 'فشل الدفع' : 'Failed'
                    : paymentStatus === 'refunded'
                      ? isRtl ? 'مسترد' : 'Refunded'
                      : paymentStatus === 'disputed'
                        ? isRtl ? 'متنازع عليه' : 'Disputed'
                        : paymentStatus === 'pending'
                          ? isRtl ? 'قيد التأكيد' : 'Pending'
                          : isRtl ? 'مجاني' : 'Free';
              const payTone =
                paymentStatus === 'paid'
                  ? 'text-emerald-400'
                  : paymentStatus === 'failed' || paymentStatus === 'disputed'
                    ? 'text-rose-400'
                    : paymentStatus === 'refunded' || paymentStatus === 'pending'
                      ? 'text-amber-300'
                      : 'text-slate-300';
              return (
                <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px] font-mono">
                  <span className="text-slate-500">
                    {isRtl ? 'آخر دفعة:' : 'Last Paid:'}{' '}
                    <span className={payTone}>{payLabel}</span>
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    {formattedHistorical}
                  </span>
                </div>
              );
            })()}
            <div className="text-[10px] font-mono text-slate-500">
              {isRtl ? 'مصدر التسعير:' : 'Pricing Source:'}{' '}
              <span className={livePricing.priceSource === 'whop_live' ? 'text-emerald-400' : livePricing.priceSource === 'unavailable' ? 'text-rose-400' : 'text-amber-300'}>
                {livePricing.priceSource === 'whop_live' ? (isRtl ? 'Whop المباشر' : 'whop_live') : livePricing.priceSource}
              </span>
            </div>
            <button
              type="button"
              onClick={handleVerifyBillingStatus}
              disabled={isVerifyingBilling}
              className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isVerifyingBilling ? 'animate-spin' : ''}`} />
              <span>{isRtl ? 'تحديث حالة الاشتراك' : 'Refresh Billing Status'}</span>
            </button>
          </div>
        </div>

        {scopedLoadError && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{scopedLoadError}</span>
            <button
              type="button"
              onClick={() => setScopedRefreshNonce((n) => n + 1)}
              className="shrink-0 rounded border border-rose-400/50 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-900/40"
            >
              {isRtl ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </div>
        )}

        {billingStatusNote && (
          <div className="mt-4 rounded-lg border border-indigo-500/30 bg-indigo-950/30 px-3.5 py-2.5 text-xs text-indigo-200">
            {billingStatusNote}
          </div>
        )}

        {/* Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-slate-800/80 mt-5">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'plans'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800/60 text-slate-400 hover:text-white'
              }`}
            >
              {isRtl ? 'الحدود والاستهلاك والخطط' : 'Workspace Quotas & Plans'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('growth')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'growth'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800/60 text-slate-400 hover:text-white'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              <span>{isRtl ? 'محرك النمو وروابط الإحالة' : 'Viral Growth & Referrals'}</span>
            </button>
          </div>

          {onOpenPrivacy && (
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="text-xs font-medium text-slate-400 hover:text-indigo-300 underline-offset-4 hover:underline"
            >
              {isRtl ? 'سياسة الدفع والإلغاء والخصوصية' : 'View Payment & Privacy Policy'}
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: WORKSPACE QUOTAS, CONNECTIONS & PLANS */}
      {activeTab === 'plans' && (
        <div className="space-y-6">
          {/* Live Workspace Quota Strip (4 Meters) */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-indigo-400" />
                  <span>
                    {isRtl ? 'استهلاك مساحة عمل المالك الحالي' : 'Workspace Usage & Deduplicated MAM Ledger'}
                    {workspaceSummary?.monthKey ? ` (${workspaceSummary.monthKey})` : ''}
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isRtl
                    ? 'المالك معفى من العد · حساب تيلغرام + ديسكورد المرتبطان بنفس المستخدم يُحسبان كعضو واحد فقط شهرياً.'
                    : 'Owner exempt from MAM · TG + DC linked under one user counts as 1 MAM · Never decrements mid-month.'}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <CreditCard className="h-4 w-4 text-emerald-400" />
                <span>{isRtl ? 'بوابة الدفع الرسمية Whop + Webhooks' : 'Official Whop Checkout + Webhooks'}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">{isRtl ? 'الأعضاء النشطون شهرياً' : 'Monthly Active Members'}</span>
                  <span className="font-mono font-bold text-white tabular-nums">{membersUsed} / {membersMax}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${membersUsed >= membersMax ? 'bg-rose-500' : membersUsed >= Math.ceil(membersMax * 0.8) ? 'bg-amber-500' : 'bg-indigo-500'}`}
                    style={{ width: `${Math.min(100, Math.round((membersUsed / Math.max(1, membersMax)) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">{isRtl ? 'مجموعات تيلغرام' : 'Telegram Groups'}</span>
                  <span className="font-mono font-bold text-white tabular-nums">{telegramUsed} / {telegramMax}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#229ED9] rounded-full"
                    style={{ width: `${Math.min(100, Math.round((telegramUsed / Math.max(1, telegramMax)) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">{isRtl ? 'خوادم ديسكورد' : 'Discord Servers'}</span>
                  <span className="font-mono font-bold text-white tabular-nums">{discordUsed} / {discordMax}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#5865F2] rounded-full"
                    style={{ width: `${Math.min(100, Math.round((discordUsed / Math.max(1, discordMax)) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">{isRtl ? 'المجتمعات المملوكة' : 'Owned Communities'}</span>
                  <span className="font-mono font-bold text-white tabular-nums">{communitiesUsed} / {communitiesMax}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.min(100, Math.round((communitiesUsed / Math.max(1, communitiesMax)) * 100))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Owner Controls: Unified vs Separate Mode + Active Connection Switcher */}
            {isOwner && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 border-t border-slate-800 pt-4 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-white flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-indigo-400" />
                      <span>{isRtl ? 'وضع مجتمعات مساحة العمل' : 'Workspace Community Mode'}</span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400">
                      {isRtl ? 'الحالي:' : 'Current:'}{' '}
                      {(effectiveWorkspace?.communityMode || 'unified') === 'unified'
                        ? isRtl ? 'موحد' : 'unified'
                        : isRtl ? 'منفصل' : 'separate'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {isRtl
                      ? 'كل مجموعة تيليغرام وخادم ديسكورد يمتلك اشتراكاً وحدوداً مستقلة تماماً. اختر هنا فقط كيفية تنظيم عرض المجتمعات داخل لوحتك.'
                      : 'Every Telegram group and Discord server always has its own independent subscription and limits. This setting only controls how communities are organized in your view.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSavingMode}
                      onClick={() => handleToggleCommunityMode('unified')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        (effectiveWorkspace?.communityMode || 'unified') === 'unified'
                          ? 'border-indigo-500 bg-indigo-600/25 text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      {isRtl ? 'مجتمع موحد' : 'Unified Community'}
                    </button>
                    <button
                      type="button"
                      disabled={isSavingMode}
                      onClick={() => void handleToggleCommunityMode('separate')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        effectiveWorkspace?.communityMode === 'separate'
                          ? 'border-indigo-500 bg-indigo-600/25 text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      {isRtl ? 'مجتمعات منفصلة (اشتراك مستقل لكل مساحة)' : 'Separate Workspaces (Independent Billing)'}
                    </button>
                  </div>
                </div>

                {(ownedTelegramGroups.length > 0 || ownedDiscordServers.length > 0) && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        {isRtl ? 'الاتصالات النشطة في مساحة العمل' : 'Active Workspace Connections'}
                      </span>
                      <button
                        type="button"
                        disabled={isSavingConnections}
                        onClick={handleSaveActiveConnections}
                        className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {isSavingConnections
                          ? isRtl ? 'جاري الحفظ...' : 'Saving...'
                          : isRtl ? 'حفظ الاتصالات النشطة' : 'Save Active Connections'}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {isRtl
                        ? 'يملك كل مالك مساحة عمل مجانية واحدة فقط (1). كل مساحة إضافية أو مجموعة/خادم إضافي يحتاج اشتراك Pro خاصاً به، وكل اشتراك يغطي مساحة واحدة فقط.'
                        : 'Each owner gets 1 Free workspace. Additional workspaces require their own Pro subscription, and each Pro subscription covers 1 workspace only.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {ownedTelegramGroups.map((g) => {
                        const isActive = selectedTgIds.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => toggleActiveConnection('telegram', g.id)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono ${
                              isActive
                                ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                                : 'border-slate-700 bg-slate-900 text-slate-400'
                            }`}
                          >
                            TG: {g.title} · {isActive ? (isRtl ? 'نشط' : 'ACTIVE') : (isRtl ? 'متوقف مؤقتاً' : 'PAUSED')}
                          </button>
                        );
                      })}
                      {ownedDiscordServers.map((s) => {
                        const isActive = selectedDcIds.includes(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => toggleActiveConnection('discord', s.id)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono ${
                              isActive
                                ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                                : 'border-slate-700 bg-slate-900 text-slate-400'
                            }`}
                          >
                            DC: {s.title} · {isActive ? (isRtl ? 'نشط' : 'ACTIVE') : (isRtl ? 'متوقف مؤقتاً' : 'PAUSED')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* PLAN COMPARISON CARDS */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* FREE PLAN CARD */}
            <div
              className={`rounded-2xl border p-6 space-y-6 flex flex-col justify-between transition-colors ${
                !isPro
                  ? 'border-emerald-500/40 bg-slate-900/50'
                  : 'border-slate-800 bg-slate-900/30'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-white">Free Starter</h3>
                    <p className="text-xs text-slate-400">
                      {isRtl ? 'للأعضاء وكل صاحب مجموعة يبدأ مشروعه' : 'For all members & single-community workspaces'}
                    </p>
                  </div>
                  {!isPro && (
                    <span className="text-xs font-mono text-emerald-400 font-semibold shrink-0">
                      {isRtl ? 'نشط الآن' : 'Active Plan'}
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-white tabular-nums">$0</span>
                  <span className="text-xs text-slate-400">/ {isRtl ? 'شهرياً' : 'month'}</span>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-300">
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'مساحة عمل مجانية واحدة لكل مالك (المساحات الإضافية تحتاج اشتراك Pro مستقل لكل مساحة)' : '1 Free workspace per owner (additional workspaces require their own Pro subscription)'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'الأعضاء مجاناً دائماً ($0) مع عزل كامل بين المساحات' : 'Members always free ($0) with strict cross-workspace isolation'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'حتى 100 عضو نشط شهرياً لهذه المساحة (المالك معفى من العد)' : 'Up to 100 Monthly Active Members for this workspace (owner exempt)'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'المنصة الأساسية وبوتا تيلغرام وديسكورد' : 'Core platform & Telegram / Discord bot commands'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'يتضمن شارة «Powered by Community OS»' : 'Includes “Powered by Community OS” badge'}</span>
                  </li>
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-800">
                <button
                  type="button"
                  disabled
                  className="w-full min-h-[42px] rounded-lg border border-slate-800 bg-slate-950 text-xs font-semibold text-slate-400 cursor-default"
                >
                  {!isPro
                    ? isRtl ? 'الخطة المجانية مفعلة تلقائياً' : 'Included by Default ($0)'
                    : isRtl ? 'تعود لهذه الخطة تلقائياً عند الإلغاء' : 'Reverts Cleanly Without Data Loss'}
                </button>
              </div>
            </div>

            {/* COMMUNITY PRO CARD */}
            <div
              className={`rounded-2xl border p-6 space-y-6 flex flex-col justify-between transition-colors ${
                isPro
                  ? 'border-amber-500/50 bg-slate-900/60'
                  : 'border-indigo-500/50 bg-slate-900/60'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-white flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-amber-400" />
                      <span>Community Pro</span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      {isRtl ? 'لمساحة عمل واحدة فقط — أتمتة وتحليلات متقدمة' : 'Covers 1 workspace only — advanced automation & analytics'}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-amber-300 font-semibold shrink-0">
                    {isPro ? (isRtl ? 'مشترك Pro' : 'Active Pro') : 'Pro Workspace'}
                  </span>
                </div>

                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-3xl font-extrabold text-white tabular-nums">
                    {livePricing.formattedPrice}
                  </span>
                  <span className="text-xs text-slate-400">
                    {livePricing.billingType === 'one_time'
                      ? isRtl ? 'لمساحة العمل' : 'per workspace (one-time)'
                      : isRtl ? '/ لمساحة العمل' : '/ workspace'}
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-700 text-slate-400">
                    {livePricing.priceSource === 'whop_live'
                      ? isRtl ? 'سعر Whop المباشر' : 'Whop Live Price'
                      : livePricing.priceSource === 'unavailable'
                        ? isRtl ? 'غير متاح' : 'Unavailable'
                        : isRtl ? 'سعر تقديري' : 'Unverified Fallback'}
                  </span>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-200">
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'حتى 1,000 عضو نشط شهرياً لهذه المساحة (10 أضعاف)' : 'Up to 1,000 Monthly Active Members for this workspace'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'فوترة وسجل دفعات وتجديد مستقل تماماً لكل مجموعة أو خادم' : 'Fully independent billing, renewal & payment history per group/server'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'عزل كامل للبيانات والصلاحيات عن بقية المساحات المملوكة' : 'Zero cross-workspace permission or subscription leakage'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'النشر المجدول والأتمتة والتحليلات المتقدمة' : 'Scheduled publishing, automations & advanced analytics'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'شبكة الثقة والحماية ومفاتيح API وWebhooks وتصدير CSV' : 'TrustGraph, Community Shield, API keys, webhooks & CSV exports'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'التحديات المخصصة، الشارات المخصصة، ومنافسات الفرق وتصدير تقارير التجربة' : 'Custom challenges, custom badges, team competitions & Experience CSV/JSON exports'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>{isRtl ? 'هوية مخصصة (إزالة شارة المنصة)' : 'Custom branding (remove Community OS badge)'}</span>
                  </li>
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
                {!isOwner ? (
                  <div className="space-y-2.5">
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300 flex items-start gap-2">
                      <Shield className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        {isRtl
                          ? `أنت تتصفح حالياً كعضو في "${community.name}". الأعضاء لا يدفعون شيئاً أبداً.`
                          : `You are viewing "${community.name}" as a Member. Members never pay. Want to run your own group? Launch 1 community free.`}
                      </span>
                    </div>
                    {onOpenCreateCommunity && (
                      <button
                        type="button"
                        onClick={onOpenCreateCommunity}
                        className="w-full min-h-[42px] rounded-lg bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-500 transition-colors"
                      >
                        {isRtl ? '+ أنشئ مجتمعك الخاص مجاناً ($0)' : '+ Create Your Own Community Free ($0)'}
                      </button>
                    )}
                  </div>
                ) : isPro ? (
                  <div className="space-y-2">
                    <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 text-center text-xs text-amber-300 font-mono">
                      {isRtl
                        ? `✓ باقة Community Pro (${livePricing.formattedPrice}) مفعلة لـ ${selectedTarget?.label || community.name}`
                        : `✓ Community Pro (${livePricing.formattedPrice}) is active for ${selectedTarget?.label || community.name}`}
                    </div>
                    <a
                      href="https://whop.com/hub"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
                    >
                      <span>{isRtl ? 'إدارة وسيلة الدفع في Whop' : 'Manage Payment in Whop'}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    {!cancelAtPeriodEnd && (
                      <button
                        type="button"
                        onClick={() => setShowCancelModal(true)}
                        className="w-full min-h-[38px] rounded-lg border border-rose-500/40 bg-rose-950/30 text-xs font-semibold text-rose-200 hover:bg-rose-900/40 transition-colors"
                      >
                        {isRtl ? 'إلغاء اشتراك هذه المساحة فقط' : 'Cancel This Workspace Subscription'}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {!connectionReady && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2.5 text-[11px] text-amber-200">
                        {connectionReadyReason ||
                          (isRtl
                            ? 'يجب ربط والتحقق من هذا الخادم أو المجموعة قبل بدء الدفع.'
                            : 'Verify bot connection for this workspace before starting checkout.')}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={isStartingCheckout || isLoadingScoped || !selectedTarget || !connectionReady || livePricing.pricingStatus === 'unavailable'}
                      onClick={handleOpenOrderSummary}
                      className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white transition-colors text-center disabled:opacity-50 px-3"
                    >
                      <Sparkles className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {isStartingCheckout
                          ? isRtl ? 'جاري تجهيز صفحة الدفع عبر Whop...' : 'Preparing Whop Checkout...'
                          : isRtl
                            ? `مراجعة الطلب وترقية "${selectedTarget?.label || community.name}" — ${livePricing.formattedPrice}`
                            : `Review & Upgrade "${selectedTarget?.label || community.name}" — ${livePricing.formattedPrice}`}
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" />
                    </button>
                    <p className="text-[11px] text-center text-slate-400">
                      {isRtl
                        ? 'دفع آمن عبر Whop · يفعّل هذه المساحة فقط · لا يؤثر على أي مجموعة أو خادم آخر'
                        : 'Server-verified Whop Checkout · Activates this workspace only · Never affects sibling groups/servers'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* STAGE 7: SCOPED PAYMENT HISTORY (STRICTLY THIS WORKSPACE) */}
          {isOwner && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 sm:p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {isRtl ? 'سجل المدفوعات الخاص بهذه المساحة' : 'Workspace Payment History'}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                    {selectedScopeKey} · {isRtl ? 'يعرض أحداث هذه المساحة فقط' : 'Strictly isolated to this workspace'}
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {activePaymentHistory.length} {isRtl ? 'عملية' : 'events'}
                </span>
              </div>
              {activePaymentHistory.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/40 p-4 text-xs text-slate-400 text-center">
                  {isRtl
                    ? 'لا توجد عمليات دفع مسجلة لهذه المساحة بعد.'
                    : 'No payment events recorded for this workspace yet.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead className="text-[11px] text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-2 pe-3 font-medium text-start">{isRtl ? 'التاريخ' : 'Date'}</th>
                        <th className="py-2 pe-3 font-medium text-start">{isRtl ? 'الحدث' : 'Event'}</th>
                        <th className="py-2 pe-3 font-medium text-start">{isRtl ? 'الحالة' : 'Status'}</th>
                        <th className="py-2 font-medium text-end">{isRtl ? 'المبلغ' : 'Amount'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {activePaymentHistory.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 pe-3 font-mono text-slate-300 whitespace-nowrap">
                            {new Date(item.occurredAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 pe-3 text-slate-200 font-mono">{item.eventType}</td>
                          <td className="py-2.5 pe-3 font-mono uppercase">{item.status}</td>
                          <td className="py-2.5 font-mono text-end tabular-nums text-white">
                            {item.formattedAmount
                              ? item.formattedAmount
                              : typeof item.amountMinorUnits === 'number' && item.currency
                                ? formatMoney(
                                    item.amountMinorUnits / Math.pow(10, getCurrencyDecimals(item.currency)),
                                    item.currency
                                  )
                                : typeof item.amountUsd === 'number'
                                  ? `${item.amountUsd.toFixed(2)}${item.currency ? ` ${item.currency}` : ''}`
                                  : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* STAGE 3: PRE-CHECKOUT ORDER SUMMARY MODAL */}
      {showOrderSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-indigo-500/40 bg-slate-950 p-6 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">
                {isRtl ? 'ملخص الطلب قبل التحويل إلى Whop' : 'Pre-Checkout Order Summary'}
              </h3>
              <p className="text-xs text-slate-400">
                {isRtl
                  ? 'يرجى التأكد من أنك ترقّي مساحة العمل الصحيحة قبل المتابعة للدفع.'
                  : 'Confirm you are upgrading the exact intended workspace before proceeding to Whop.'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isRtl ? 'المنصة' : 'Platform'}</span>
                <span className="font-mono font-bold text-white uppercase">{selectedTarget?.platform || 'community'}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isRtl ? 'اسم المساحة' : 'Workspace Name'}</span>
                <span className="font-semibold text-white truncate max-w-[200px]">{selectedTarget?.label || community.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isRtl ? 'المعرّف المستقل' : 'Workspace Scope'}</span>
                <span className="font-mono text-[11px] text-indigo-300 truncate max-w-[200px]">{selectedScopeKey}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                <span className="text-slate-400">{isRtl ? 'الخطة' : 'Plan'}</span>
                <span className="font-bold text-amber-300">Community Pro</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isRtl ? 'السعر' : 'Price'}</span>
                <span className="font-mono font-bold text-white">
                  {livePricing.formattedPrice}{' '}
                  <span className="text-[10px] text-slate-400">
                    ({livePricing.priceSource === 'whop_live'
                      ? (isRtl ? 'Whop مباشر' : 'live')
                      : livePricing.priceSource === 'unavailable'
                        ? (isRtl ? 'غير متوفر' : 'unavailable')
                        : (isRtl ? 'تقديري غير موثق' : 'fallback')})
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isRtl ? 'دورة الفوترة' : 'Billing Period'}</span>
                <span className="text-slate-200">{billingPeriodLabel}</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isRtl
                ? 'سيتم تفعيل الاشتراك فقط بعد وصول Webhook موقّع ومُتحقق منه من Whop، ولهذه المساحة وحدها فقط دون حذف أي بيانات عند الإلغاء أو الانتهاء.'
                : 'Activation occurs strictly after a verified Whop webhook is received, for this workspace only. Cancelling or expiring never deletes workspace data.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOrderSummary(false)}
                className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-900 px-3.5 text-xs font-semibold text-slate-300 hover:text-white"
              >
                {isRtl ? 'رجوع' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isStartingCheckout}
                onClick={handleStartProCheckout}
                className="min-h-[38px] rounded-lg bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                {isStartingCheckout
                  ? isRtl ? 'جاري التحويل...' : 'Redirecting...'
                  : isRtl ? 'المتابعة للدفع عبر Whop' : 'Proceed to Whop Checkout'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 7: CANCEL SUBSCRIPTION CONFIRMATION MODAL */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-950 p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white">
              {isRtl ? 'تأكيد إلغاء اشتراك هذه المساحة' : 'Confirm Workspace Subscription Cancellation'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {isRtl
                ? `سيتم إلغاء اشتراك «${selectedTarget?.label || community.name}» (${selectedScopeKey}) فقط. لن تتأثر أي مجموعة تيليغرام أو خادم ديسكورد آخر، ولن يتم حذف أي بيانات.`
                : `Only "${selectedTarget?.label || community.name}" (${selectedScopeKey}) will be canceled. Sibling Telegram groups and Discord servers are untouched, and zero data will be deleted.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-900 px-3.5 text-xs font-semibold text-slate-300 hover:text-white"
              >
                {isRtl ? 'تراجع' : 'Keep Pro'}
              </button>
              <button
                type="button"
                disabled={isCancelingSub}
                onClick={handleCancelSubscription}
                className="min-h-[38px] rounded-lg bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-60"
              >
                {isCancelingSub
                  ? isRtl ? 'جاري الإلغاء...' : 'Cancelling...'
                  : isRtl ? 'تأكيد الإلغاء' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: VIRAL GROWTH & REFERRAL LINKS */}
      {activeTab === 'growth' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
              <div className="h-9 w-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Users className="h-5 w-5" />
              </div>
              <h4 className="text-sm font-bold text-white">
                {isRtl ? 'جوازات أعضاء قابلة للمشاركة' : 'Shareable Member Passports'}
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isRtl
                  ? 'يمتلك كل عضو رابطاً عاماً يعرض فقط المهارات والمساهمات التي تم التحقق منها ومراجعتها.'
                  : 'Every member has a public URL showcasing only verified peer-reviewed skills and contributions.'}
              </p>
              <div className="pt-2">
                <a
                  href={`/p/${encodeURIComponent(previewPassportUserId || community.ownerId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300 font-mono"
                >
                  <span>{isRtl ? 'معاينة الجواز العام' : 'Preview Public Passport'}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
              <div className="h-9 w-9 rounded-lg bg-amber-600/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Sparkles className="h-5 w-5" />
              </div>
              <h4 className="text-sm font-bold text-white">
                {isRtl ? 'سجل النتائج العامة الموثقة' : 'Public Verified Outcomes'}
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isRtl
                  ? 'اعرض المخرجات والإنجازات الموثقة أمام الشركاء والرعاة والأعضاء الجدد.'
                  : 'Showcase deliverables and verified achievements to prospective partners, sponsors, and contributors.'}
              </p>
              <div className="pt-2">
                {previewOutcomeId ? (
                  <a
                    href={`/outcome/${encodeURIComponent(previewOutcomeId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 font-mono"
                  >
                    <span>{isRtl ? 'معاينة النتيجة العامة' : 'Preview Public Outcome'}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-500">
                    <span>
                      {isRtl
                        ? 'لا توجد نتيجة عامة موثقة بعد — راجع أول مساهمة لنشرها'
                        : 'No verified public outcome yet — review a deliverable to publish'}
                    </span>
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
              <div className="h-9 w-9 rounded-lg bg-emerald-600/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Share2 className="h-5 w-5" />
              </div>
              <h4 className="text-sm font-bold text-white">
                {isRtl ? 'روابط إحالة ودعوة المجتمع' : 'Community Referral Links'}
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isRtl
                  ? 'تتبّع النقرات وتحوّل الأعضاء الجدد عبر مجتمعات ديسكورد وتيلغرام.'
                  : 'Track referral clicks and member conversions across Discord and Telegram communities.'}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
                >
                  {copiedLink ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-400 font-mono">{isRtl ? 'تم نسخ الرابط!' : 'Copied Link!'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-indigo-400" />
                      <span>{isRtl ? 'نسخ رابط الدعوة' : 'Copy Referral Link'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <GrowthKitCard community={community} lang={lang} />
        </div>
      )}
    </div>
  );
};
